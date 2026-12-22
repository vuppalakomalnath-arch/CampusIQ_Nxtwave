/**
 * Safe, resumable, idempotent embedding audit & reindexing utility.
 * Defaults to --dry-run (read-only). Pass --apply to re-embed mismatched/non-semantic chunks.
 */
const mongoose = require('mongoose');
const env = require('../config/env');
const aiConfig = require('../config/ai');
const DocumentChunk = require('../models/DocumentChunk');
const embeddingService = require('../rag/embeddingService');
const vectorStoreService = require('../rag/vectorStoreService');

function isSparsePseudoVector(vector) {
  if (!Array.isArray(vector) || vector.length === 0) return true;
  let zeroCount = 0;
  for (let i = 0; i < vector.length; i++) {
    if (vector[i] === 0) zeroCount += 1;
  }
  // Deterministic word-hash vectors leave the majority of 768 buckets at exact 0
  return zeroCount / vector.length > 0.7;
}

function classifyChunkEmbedding(chunk, canonicalDim = 768) {
  if (!chunk || typeof chunk !== 'object') {
    return { needsReindex: true, reason: 'invalid_chunk' };
  }

  if (chunk.isSemanticEmbedding === false) {
    return { needsReindex: true, reason: 'non_semantic_flag' };
  }

  if (
    chunk.embeddingProvider === 'mock' ||
    chunk.embeddingModel === 'deterministic-hash-768'
  ) {
    return { needsReindex: true, reason: 'mock_provider_metadata' };
  }

  const validVec = embeddingService.validateVector(chunk.embedding, canonicalDim);
  if (!validVec.valid) {
    return { needsReindex: true, reason: 'invalid_or_mismatched_vector' };
  }

  if (
    typeof chunk.embeddingDimension === 'number' &&
    chunk.embeddingDimension !== canonicalDim
  ) {
    return { needsReindex: true, reason: 'dimension_metadata_mismatch' };
  }

  // Legacy vector without metadata: distinguish real dense semantic vector from deterministic fallback
  if (chunk.isSemanticEmbedding === undefined || chunk.embeddingDimension === undefined) {
    if (chunk.text) {
      const pseudoCandidate = embeddingService.generateDeterministicVector(chunk.text, canonicalDim);
      const similarity = vectorStoreService.cosineSimilarity(chunk.embedding, pseudoCandidate);
      if (similarity >= 0.999) {
        return { needsReindex: true, reason: 'legacy_deterministic_fallback' };
      }
    }
    if (isSparsePseudoVector(chunk.embedding)) {
      return { needsReindex: true, reason: 'legacy_sparse_pseudo_vector' };
    }
    return { needsReindex: false, reason: 'legacy_valid_semantic' };
  }

  return { needsReindex: false, reason: 'verified_semantic' };
}

async function runReindex({ apply = false, batchSize = 50 } = {}) {
  await mongoose.connect(env.MONGODB_URI);

  const canonicalDim = aiConfig.embeddings.dimension || 768;
  let totalActive = 0;
  let totalFlagged = 0;
  let legacyValidSkipped = 0;
  let updated = 0;
  let failed = 0;
  let lastId = null;

  while (true) {
    const query = { status: 'ACTIVE' };
    if (lastId) query._id = { $gt: lastId };

    const batch = await DocumentChunk.find(query)
      .select('+embedding')
      .sort({ _id: 1 })
      .limit(batchSize);

    if (batch.length === 0) break;

    for (const chunk of batch) {
      lastId = chunk._id;
      totalActive += 1;

      const classification = classifyChunkEmbedding(chunk, canonicalDim);
      if (!classification.needsReindex) {
        if (classification.reason === 'legacy_valid_semantic') {
          legacyValidSkipped += 1;
        }
        continue;
      }

      totalFlagged += 1;
      if (!apply) continue;

      try {
        const emb = await embeddingService.embedText(chunk.text, { requireSemantic: true });
        const check = embeddingService.validateVector(emb.vector, canonicalDim);
        if (!check.valid) {
          throw new Error(check.reason);
        }

        chunk.embedding = emb.vector;
        chunk.embeddingDimension = emb.dimension;
        chunk.embeddingModel = emb.model;
        chunk.embeddingProvider = emb.provider;
        chunk.isSemanticEmbedding = true;
        await chunk.save();
        updated += 1;
      } catch (err) {
        failed += 1;
        console.warn(`[Reindex] Failed chunk ${chunk._id}: ${err.message}`);
      }
    }
  }

  console.log(
    `[Reindex] Active chunks: ${totalActive} | Legacy valid skipped: ${legacyValidSkipped} | Chunks needing re-embedding: ${totalFlagged}`
  );

  if (!apply) {
    console.log('[Reindex] Dry-run complete. Re-run with --apply when a semantic embedding provider is configured.');
  } else {
    console.log(`[Reindex] Completed. Updated: ${updated}, Failed: ${failed}`);
  }

  await mongoose.disconnect();
  return {
    totalActive,
    legacyValidSkipped,
    totalFlagged,
    updated,
    failed,
    dryRun: !apply,
  };
}

if (require.main === module) {
  const apply = process.argv.includes('--apply');
  runReindex({ apply })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Reindex] Fatal error:', err.message);
      process.exit(1);
    });
}

module.exports = { runReindex, classifyChunkEmbedding, isSparsePseudoVector };
