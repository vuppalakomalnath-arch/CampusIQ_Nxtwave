const { Queue } = require('bullmq');
const IORedis = require('ioredis');
const env = require('../config/env');
const ingestionService = require('../rag/ingestionService');

let documentQueue = null;
let isRedisAvailable = false;
const inFlightLocalJobs = new Set();

if (env.REDIS_URL && !env.REDIS_URL.includes('127.0.0.1') && !env.REDIS_URL.includes('localhost')) {
  try {
    const redisConnection = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
      retryStrategy: () => null,
    });

    redisConnection.on('error', () => {
      isRedisAvailable = false;
    });

    redisConnection
      .connect()
      .then(() => {
        console.log('[Queue] Cloud Redis connection established for BullMQ');
        isRedisAvailable = true;
        documentQueue = new Queue('document-processing', {
          connection: redisConnection,
          defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: true,
            removeOnFail: 50,
          },
        });
      })
      .catch(() => {
        isRedisAvailable = false;
      });
  } catch (err) {
    isRedisAvailable = false;
  }
} else {
  isRedisAvailable = false;
}

const addDocumentProcessingJob = async (documentId, versionNumber = 1) => {
  const jobKey = `doc_${documentId}_v${versionNumber}`;

  if (isRedisAvailable && documentQueue) {
    try {
      const existingJob = await documentQueue.getJob(jobKey);
      if (existingJob) {
        const state = await existingJob.getState();
        if (['active', 'waiting', 'delayed'].includes(state)) {
          return { jobId: existingJob.id, mode: 'bullmq', deduplicated: true };
        }
        await existingJob.remove().catch(() => {});
      }

      const job = await documentQueue.add(
        'process_doc',
        { documentId, versionNumber },
        { jobId: jobKey }
      );
      console.log(`[Queue] BullMQ job added: ${job.id}`);
      return { jobId: job.id, mode: 'bullmq', deduplicated: false };
    } catch (e) {
      console.warn(`[Queue] BullMQ enqueue error: ${e.message}. Executing async fallback.`);
    }
  }

  if (inFlightLocalJobs.has(jobKey)) {
    return { jobId: jobKey, mode: 'in_process', deduplicated: true };
  }

  inFlightLocalJobs.add(jobKey);
  setImmediate(async () => {
    try {
      await ingestionService.processDocument(documentId, versionNumber);
    } catch (err) {
      console.error(`[Queue Fallback] Error processing document ${documentId}:`, err.message);
    } finally {
      inFlightLocalJobs.delete(jobKey);
    }
  });

  return { jobId: `local_${jobKey}`, mode: 'in_process', deduplicated: false };
};

module.exports = { documentQueue, addDocumentProcessingJob, inFlightLocalJobs };
