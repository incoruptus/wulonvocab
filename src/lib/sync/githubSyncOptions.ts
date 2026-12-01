import { loadGitHubAuth, refreshGitHubAuthorization } from "../githubOAuth";
import { githubGistAccessFromAuth } from "./githubGist";
import type { SyncGistConfig } from "./types";

export interface GitHubSyncOptions {
  githubAccess?: ReturnType<typeof githubGistAccessFromAuth>;
  allowGistCreate?: boolean;
}

/** 从本机授权记录构造单次同步选项；令牌不会进入返回的持久化配置。 */
export async function loadGitHubSyncOptions(gist: SyncGistConfig | null | undefined): Promise<GitHubSyncOptions> {
  if (gist?.tokenSource !== "github-app") return {};
  let auth = await loadGitHubAuth();
  const now = Date.now();
  if (auth?.tokens.expiresAt && auth.tokens.expiresAt <= now + 60_000) {
    if (!auth.tokens.refreshToken) throw new Error("GitHub 本机授权已过期，请重新连接 GitHub");
    const current = auth;
    auth = await refreshGitHubAuthorization({ loadAuth: async () => current, now });
  }
  return {
    githubAccess: githubGistAccessFromAuth(auth),
    allowGistCreate: gist.allowCreate === true,
  };
}
