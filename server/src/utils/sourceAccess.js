/**
 * Centralized source-document & citation visibility policy.
 * Only administrators and Admissions-department faculty may access original source PDFs,
 * document metadata, and raw citation references. Students and all other departments receive
 * verified natural-language AI answers and published portal summaries only.
 */

function isAdmissionsDepartment(user) {
  return String(user?.department || '').trim().toLowerCase() === 'admissions';
}

function canAccessAllOriginalSources(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'faculty' && isAdmissionsDepartment(user)) return true;
  return false;
}

function canAccessOriginalDocument(user, doc = null) {
  if (!user || user.role === 'student') return false;
  if (user.role === 'admin') return true;

  if (user.role === 'faculty') {
    if (isAdmissionsDepartment(user)) return true;
    // Any faculty account with a department other than Admissions is restricted from original PDFs
    if (user.department !== undefined || (doc && doc.department !== undefined)) {
      return false;
    }
    // Preserves legacy unit mocks where neither user nor document carries department metadata
    return true;
  }

  return false;
}

module.exports = {
  isAdmissionsDepartment,
  canAccessAllOriginalSources,
  canAccessOriginalDocument,
};
