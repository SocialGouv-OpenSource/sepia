// Synthetic native worker for GIT2-A. This is not the pi runtime or a model test.
const fs = require('node:fs');
const [role, host] = process.argv.slice(2);
const before = fs.readFileSync('/project/shared.txt', 'utf8');
fs.writeFileSync('/project/shared.txt', role);
fs.writeFileSync('/project/' + role + '-only', role);
let readonly = false;
try { fs.writeFileSync('/opt/sepia/pkg/bin/pi', 'changed'); } catch (e) { readonly = e.code === 'EROFS'; }
console.log(JSON.stringify({ready: role, before, hostVisible: fs.existsSync(host), git: fs.existsSync('/project/.git'), sibling: fs.existsSync('/project/' + (role === 'a' ? 'b' : 'a') + '-only'), readonly}));
const check = setInterval(() => {
  if (!fs.existsSync('/run/proceed')) return;
  clearInterval(check);
  console.log(JSON.stringify({done: role, value: fs.readFileSync('/project/shared.txt', 'utf8')}));
}, 20);
