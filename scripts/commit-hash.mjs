// ビルドに埋め込むコミットハッシュ。CI では GITHUB_SHA、
// ローカルでは git の HEAD。どちらも取れなければ 'dev'。
import { execSync } from 'node:child_process';

export function commitHash() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'dev';
  }
}
