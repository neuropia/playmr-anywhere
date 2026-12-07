// Electron 없이 서버만 실행 (개발/테스트용): npm run server
'use strict';
const path = require('path');
const { createServer } = require('./server');

const dataDir = process.env.PLAYMR_DATA || path.join(__dirname, '..', '.data');
const app = createServer({ dataDir });
app.listen(parseInt(process.env.PORT || '8080', 10)).then(port => {
  console.log(`PlayMR server ready: http://127.0.0.1:${port}/console  (data: ${dataDir})`);
});
process.on('SIGINT', () => app.close().then(() => process.exit(0)));
