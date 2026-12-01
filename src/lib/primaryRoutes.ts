import { BASE_PATH } from "./paths";

/** 六个一级界面：首页、学习、词库、导入、AI Skill、我的 */
export const PRIMARY_ROUTES = ["/", "/learn", "/books", "/import", "/skill", "/settings"] as const;
const PRIMARY_SET = new Set<string>(PRIMARY_ROUTES);

/**
 * 判断当前路由是否为一级界面。
 * 兼容 usePathname 带部署前缀（/wulonvocab/learn）与不带（/learn）两种形态。
 * base 参数仅用于测试注入，运行期使用构建时的 BASE_PATH。
 */
export function isPrimaryRoute(pathname: string | null, base: string = BASE_PATH): boolean {
  let path = pathname || "/";
  if (base && (path === base || path.startsWith(`${base}/`))) {
    path = path.slice(base.length) || "/";
  }
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return PRIMARY_SET.has(path || "/");
}
