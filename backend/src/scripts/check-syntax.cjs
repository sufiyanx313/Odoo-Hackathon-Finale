const { globSync } = require('node:fs');
const { spawnSync } = require('node:child_process');

for (const file of globSync(['src/**/*.js', 'src/**/*.cjs'])) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
