module.exports = async function handler(req, res) {
  res.status(200).json({
    ok: true,
    endpoints: {
      saveCodexData: 'POST /api/codex-data',
      getCodexData: 'GET /api/user-data?user=<uuid>',
      getCodexSvg: 'GET /image/user-data?user=<uuid>',
    },
  });
};
