import { describe, expect, it } from "vitest";
import {
  githubAvatarUrl,
  githubIdentityFromProfile,
  normalizeGitHubIdentity,
  normalizeGitHubIdentitySettings,
  updateGitHubIdentityDisplayName,
} from "./githubIdentity";
import type { AppSettings } from "./types";

const settings: AppSettings = {
  theme: "system",
  accent: "blue",
  uiScale: 1,
  sidebarCollapsed: false,
  lastBookId: null,
};

describe("GitHub 身份资料", () => {
  it("只接受验证后的数字 ID、登录名与 HTTPS 头像", () => {
    const identity = githubIdentityFromProfile({
      id: 12345,
      login: "incoruptus",
      name: "龙",
      avatar_url: "https://avatars.githubusercontent.com/u/12345?v=4",
    }, null, 1000);
    expect(identity).toEqual({
      githubId: "12345",
      login: "incoruptus",
      displayName: "龙",
      avatarUrl: "https://avatars.githubusercontent.com/u/12345?v=4",
      connectedAt: 1000,
    });
    expect(normalizeGitHubIdentity({ ...identity, githubId: "not-a-number" })).toBeNull();
    expect(normalizeGitHubIdentity({ ...identity, login: "bad--login" })).toBeNull();
    expect(normalizeGitHubIdentity({ ...identity, avatarUrl: "http://example.com/avatar.png" })?.avatarUrl).toBeUndefined();
  });

  it("显示名可修改，GitHub ID 与登录名保持不变", () => {
    const identity = githubIdentityFromProfile({ id: 7, login: "octocat", name: "Octo Cat" }, null, 10)!;
    const renamed = updateGitHubIdentityDisplayName(identity, "  我的显示名  ");
    expect(renamed.displayName).toBe("我的显示名");
    expect(renamed.githubId).toBe(identity.githubId);
    expect(renamed.login).toBe(identity.login);
    expect(updateGitHubIdentityDisplayName(identity, "   ").displayName).toBe("octocat");
    expect(githubAvatarUrl({ ...identity, avatarUrl: undefined })).toContain("/u/7");
  });

  it("仅同一账号重新连接时保留显示名与首次连接时间", () => {
    const previous = githubIdentityFromProfile({ id: 7, login: "octocat", name: "Octo Cat" }, null, 10)!;
    const renamed = updateGitHubIdentityDisplayName(previous, "我的显示名");
    const same = githubIdentityFromProfile({ id: 7, login: "octocat", name: "New Name" }, renamed, 30)!;
    expect(same.displayName).toBe("我的显示名");
    expect(same.connectedAt).toBe(10);
    const renamedAccount = githubIdentityFromProfile({ id: 7, login: "new-login", name: "New Name" }, renamed, 30)!;
    expect(renamedAccount.login).toBe("new-login");
    expect(renamedAccount.displayName).toBe("我的显示名");
    expect(renamedAccount.connectedAt).toBe(10);

    const other = githubIdentityFromProfile({ id: 8, login: "other-user", name: "Other" }, renamed, 30)!;
    expect(other.displayName).toBe("Other");
    expect(other.connectedAt).toBe(30);
  });

  it("同步设置净化身份并丢弃意外夹带的令牌字段", () => {
    const identity = githubIdentityFromProfile({ id: 9, login: "example-user", name: "Example" }, null, 20)!;
    const raw = {
      ...settings,
      githubIdentity: { ...identity, accessToken: "secret-token", refreshToken: "secret-refresh" },
    } as AppSettings;
    const normalized = normalizeGitHubIdentitySettings(raw);
    expect(normalized.githubIdentity).toEqual(identity);
    expect(JSON.stringify(normalized)).not.toContain("secret-token");
    expect(JSON.stringify(normalized)).not.toContain("refreshToken");
    expect(normalizeGitHubIdentitySettings({ ...settings, githubIdentity: { ...identity, githubId: 0 } as never }).githubIdentity).toBeUndefined();
  });
});
