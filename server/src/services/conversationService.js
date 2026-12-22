const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const Feedback = require('../models/Feedback');
const citationValidator = require('../rag/citationValidator');

class ConversationService {
  sanitizeMessageForRole(m, role) {
    const obj = typeof m.toObject === 'function' ? m.toObject() : { ...m };
    if (role === 'student' && obj.role === 'assistant') {
      return {
        _id: obj._id,
        conversation: obj.conversation,
        role: obj.role,
        content: citationValidator.stripInlineCitations(obj.content),
        answerStatus: obj.answerStatus,
        sourceReferences: [],
        retrievalMetadata: {
          confidenceCategory:
            obj.answerStatus === 'GROUNDED'
              ? obj.retrievalMetadata?.confidenceCategory || 'Grounded'
              : 'Unavailable',
        },
        suggestedFollowUps: obj.suggestedFollowUps || [],
        createdAt: obj.createdAt,
        updatedAt: obj.updatedAt,
      };
    }
    return obj;
  }

  async listUserConversations(userId) {
    return await Conversation.find({ user: userId })
      .populate('selectedKnowledgeBases', 'name slug department')
      .sort({ updatedAt: -1 });
  }

  async getConversation(id, userOrId) {
    const userId = userOrId?._id || userOrId;
    const role = userOrId?.role || null;
    const conversation = await Conversation.findOne({ _id: id, user: userId }).populate(
      'selectedKnowledgeBases',
      'name slug department'
    );

    if (!conversation) {
      const error = new Error('Conversation not found');
      error.statusCode = 404;
      throw error;
    }

    const rawMessages = await Message.find({ conversation: id }).sort({ createdAt: 1 });
    const messages = role === 'student' ? rawMessages.map((m) => this.sanitizeMessageForRole(m, role)) : rawMessages;

    return {
      conversation,
      messages,
    };
  }

  async createConversation({ userId, title, selectedKnowledgeBases, departmentScope, language }) {
    return await Conversation.create({
      user: userId,
      title: title || 'New Chat',
      selectedKnowledgeBases: selectedKnowledgeBases || [],
      departmentScope: departmentScope || 'All',
      language: language || 'en',
    });
  }

  async deleteConversation(id, userId) {
    const conversation = await Conversation.findOneAndDelete({ _id: id, user: userId });
    if (!conversation) {
      const error = new Error('Conversation not found');
      error.statusCode = 404;
      throw error;
    }

    await Message.deleteMany({ conversation: id });
    await Feedback.deleteMany({ conversation: id });

    return { message: 'Conversation deleted successfully' };
  }

  async exportConversation(id, userOrId, format = 'markdown') {
    const role = userOrId?.role || null;
    const isStudent = role === 'student';
    const { conversation, messages } = await this.getConversation(id, userOrId);

    if (format === 'json') {
      return {
        title: conversation.title,
        createdAt: conversation.createdAt,
        messages: messages.map((m) => ({
          role: m.role,
          content: isStudent && m.role === 'assistant' ? citationValidator.stripInlineCitations(m.content) : m.content,
          ...(isStudent ? {} : { sources: m.sourceReferences }),
          timestamp: m.createdAt,
        })),
      };
    }

    // Markdown format
    let md = `# CampusIQ Conversation: ${conversation.title}\n`;
    md += `**Date:** ${new Date(conversation.createdAt).toLocaleString()}\n`;
    md += `**Department Scope:** ${conversation.departmentScope}\n\n---\n\n`;

    messages.forEach((m) => {
      const roleName = m.role === 'user' ? '🧑 Student' : '🤖 CampusIQ Assistant';
      const content = isStudent && m.role === 'assistant' ? citationValidator.stripInlineCitations(m.content) : m.content;
      md += `### ${roleName} (${new Date(m.createdAt).toLocaleTimeString()})\n\n`;
      md += `${content}\n\n`;

      if (!isStudent && m.sourceReferences && m.sourceReferences.length > 0) {
        md += `**Cited Sources:**\n`;
        m.sourceReferences.forEach((s) => {
          md += `- **${s.documentTitle}** (${s.department}, Page ${s.pageNumber}) — Relevance: ${Math.round((s.relevanceScore || 0) * 100)}%\n`;
        });
        md += '\n';
      }
      md += `---\n\n`;
    });

    return md;
  }
}

module.exports = new ConversationService();
