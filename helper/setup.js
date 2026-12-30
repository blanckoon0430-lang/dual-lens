// Claude Code와 Codex를 공식 설치 프로그램으로 설치하고, 이어서 구독으로 로그인한다.
import { COMMAND, cleanEnv, locate, status } from './agents.js';
import { terminal } from './system.js';

const INSTALL = { claude: 'irm https://claude.ai/install.ps1 | iex', gpt: 'irm https://chatgpt.com/codex/install.ps1 | iex' };
const LOGIN = { claude: 'auth login', gpt: 'login' };

export async function connect(who) {
  let at = locate(COMMAND[who]);
  if (!at) { await terminal({ ...cleanEnv(), DL_STEP: 'install', DL_ARGS: INSTALL[who] }); at = locate(COMMAND[who]); }
  if (at && (await status(who).catch(() => null))?.login !== 'plan') await terminal({ ...cleanEnv(), DL_STEP: 'login', DL_FILE: at.file, DL_ARGS: LOGIN[who] });
}
