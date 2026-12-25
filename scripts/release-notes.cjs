// Give every set of new commits at least a patch release. The conventional
// analyzer can still select a higher minor or major version.
exports.analyzeCommits = async (_config, {commits}) =>
  commits.some(({message}) => /^[^\s:]+(?:\([^\r\n)]*\))?!:/m.test(message)) ? 'major' : 'patch';

exports.generateNotes = async (_config, context) => {
  return context.commits.map(({message, hash}) => {
    const subject = message.split(/\r?\n/, 1)[0].trim() || 'Untitled change';
    return `- ${subject} (${hash.slice(0, 7)})`;
  }).join('\n');
};
