/**
 * WulonVocab 领域模型
 * ------------------------------------------------------------------
 * 设计原则：
 * 1. 一切内容围绕「字段（Section）」组织：词条不预设固定字段，
 *    由 Schema 描述字段清单，渲染器/编辑器按 Schema 动态生成 UI。
 * 2. 每种字段类型（SectionType）拥有确定的「规范值形态」（canonical value shape），
 *    导入任何来源的数据都会经过 normalize 收敛到规范形态。
 * 3. Schema 中不存在的键不会被丢弃：保留在 entry.values 中，
 *    并在编辑器中提示用户「提升为字段」。
 */

// ============================================================
// 纸张与版面
// ============================================================

export type PaperId = "A4" | "A5" | "B5iso" | "B5jis" | "16K" | "32K" | "custom";

export interface PaperSize {
  id: PaperId;
  name: string;
  /** mm */
  width: number;
  /** mm */
  height: number;
  note?: string;
}

export type Orientation = "portrait" | "landscape";

export type PaperTone = "white" | "cream" | "gray";

export type AccentId = "blue" | "violet" | "teal" | "amber" | "rose" | "green" | "gray";

export interface MarginSetting {
  /** mm */
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** 装订边额外留白（mm），与 mirror 配合实现奇偶页镜像 */
  gutter: number;
  /** 双面打印时镜像左右边距 */
  mirror: boolean;
}

/** 导出卡片主题（=结构骨架，见 docs/research/themes-2026-10.md） */
export type CardStyle = "dictionary" | "swiss" | "notebook" | "flashcard";

// ============================================================
// 字段体系（动态字段管理核心）
// ============================================================

export type SectionType =
  | "text"
  | "markdown"
  | "list"
  | "tags"
  | "pronunciation"
  | "senses"
  | "examples"
  | "keyvalue"
  | "transforms"
  | "table"
  | "image"
  | "quote"
  | "rating"
  | "divider";

export interface SectionOptions {
  // text
  prefix?: string;
  // list
  ordered?: boolean;
  // tags
  color?: AccentId;
  // pronunciation
  showUk?: boolean;
  showUs?: boolean;
  showAudio?: boolean;
  // senses
  groupByPos?: boolean;
  posStyle?: "badge" | "plain" | "inline";
  showDefinition?: boolean;
  showTranslation?: boolean;
  showExamples?: boolean;
  showUsage?: boolean;
  showPatterns?: boolean;
  showSynonyms?: boolean;
  showAntonyms?: boolean;
  showCollocations?: boolean;
  showNotes?: boolean;
  // examples
  showZh?: boolean;
  numbering?: boolean;
  // keyvalue
  keyLabel?: string;
  valueLabel?: string;
  inline?: boolean;
  // transforms
  showPos?: boolean;
  showNote?: boolean;
  // table
  zebra?: boolean;
  headerRow?: boolean;
  // image
  imageHeight?: number;
  showCaption?: boolean;
  // quote
  tone?: "info" | "tip" | "warning";
  // rating
  max?: number;
  label?: string;
  style?: "stars" | "dots";
  // divider
  dividerStyle?: "solid" | "dashed" | "dotted";
  // markdown
  placeholder?: string;
}

export interface SectionDef {
  id: string;
  /** 数据键：entry.values[key] 的键，Schema 内唯一 */
  key: string;
  /** 显示名：卡片与编辑器中展示 */
  label: string;
  type: SectionType;
  /** lucide 图标名 */
  icon?: string;
  /** 强调色（用于标签、标记、分隔线） */
  color?: AccentId;
  order: number;
  /** 全局显示开关（导出/预览；schema 内不改排序） */
  visible: boolean;
  /** 内置字段（来自模板，可删除但会有提示） */
  builtin?: boolean;
  description?: string;
  /** 是否在导出卡片中占据整行（默认 true）；false 时相邻字段可并排 */
  fullWidth?: boolean;
  options: SectionOptions;
}

export interface Schema {
  version: 1;
  /** 字段模板来源（用于界面展示） */
  presetId?: string;
  sections: SectionDef[];
}

// -------- 各字段类型的规范值形态 --------

export interface PronunciationValue {
  uk?: string;
  us?: string;
  audioUk?: string;
  audioUs?: string;
}

export interface ExampleItem {
  en: string;
  zh?: string;
  source?: string;
}

export interface SenseItem {
  id: string;
  /** 词性，如 v. / n. / adj. */
  pos: string;
  /** 目标语言释义（中文） */
  translation: string;
  /** 源语言释义（英文） */
  definition: string;
  examples: ExampleItem[];
  usage: string;
  patterns: string[];
  synonyms: string[];
  antonyms: string[];
  collocations: string[];
  notes: string;
  /** 内部标记：渲染分页续块（仅存在于切片克隆中，不入库） */
  cont?: boolean;
  /** 内部标记：原始义项序号（0 基，仅存在于切片克隆中）——跨页连续编号 */
  printNo?: number;
}

export interface KeyValueItem {
  key: string;
  value: string;
}

export interface TransformItem {
  form: string;
  pos?: string;
  note?: string;
}

export interface TableValue {
  columns: string[];
  rows: string[][];
}

export interface ImageValue {
  url: string;
  caption?: string;
}

export interface RatingValue {
  value: number;
  max: number;
  label?: string;
}

export type SectionValue =
  | string
  | string[]
  | PronunciationValue
  | SenseItem[]
  | ExampleItem[]
  | KeyValueItem[]
  | TransformItem[]
  | TableValue
  | ImageValue[]
  | RatingValue
  | null;

// ============================================================
// 词条
// ============================================================

export type EntryStatus = "new" | "learning" | "mastered";
/** 词库学习状态：缺省视为 active；暂停/归档仍保留内容与历史。 */
export type BookStudyState = "active" | "paused" | "archived";
/** 公共选择题题库提供方；官方为内置默认，自定义可覆盖，off 为显式停用。 */
export type PublicQuizBankProvider = "official" | "custom" | "off";

export type EntrySourceKind = "manual" | "import" | "lookup" | "ai";

export interface EntrySource {
  kind: EntrySourceKind;
  label?: string;
  at: number;
}

/** 顽固词暂时搁置：到期后自动回到原学习队列，不改 SRS。 */
export interface EntrySuspension {
  /** 恢复学习的 epoch ms */
  until: number;
  /** 本次搁置的操作时间，随条目主体同步 */
  at: number;
}

export interface Entry {
  id: string;
  headword: string;
  /** 词条级标签：用于列表筛选（与「情景标签」字段相互独立） */
  tags: string[];
  status: EntryStatus;
  starred: boolean;
  /** sectionKey -> 规范值（可能包含 Schema 之外的键，不丢数据） */
  values: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  source?: EntrySource;
  /** 学习调度状态（SRS，见 lib/study） */
  srs?: import("./study/types").StudySrs;
  /** 顽固词搁置；缺省或 until <= now 时不暂停出题 */
  suspension?: EntrySuspension;
}

// ============================================================
// 词库（Wordbook）
// ============================================================

export interface WordbookMetaInfo {
  language?: string;
  level?: string;
  coverEmoji?: string;
}

export interface Wordbook {
  id: string;
  name: string;
  description?: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  schema: Schema;
  entries: Entry[];
  exportSettings: ExportSettings;
  meta?: WordbookMetaInfo;
  /** 学习状态：active 正常学习；paused 暂停但到期时钟继续；archived 归档、仍可浏览 */
  studyState?: BookStudyState;
  /** 学习（SRS）配置与每日记录 */
  study?: import("./study/types").BookStudy;
  /** 命名保存视图：用户数据，随词库同步；临时排序筛选仍留本机 */
  savedViews?: import("./viewPrefs").SavedView[];
  /** 当前词库引用的用户级个人题库；首版一词库引用一个题库 */
  quizLibraryId?: string;
  /** 旧版本兼容字段；新数据迁移到 quizLibraries 后不再写入 */
  personalQuizBank?: import("./study/quizBank").PersonalQuizQuestion[];
}

/** 用户级个人选择题题库：不属于任何词库，可被多个词库引用并随加密同步空间传播 */
export interface QuizLibrary {
  id: string;
  name: string;
  description?: string;
  questions: import("./study/quizBank").PersonalQuizQuestion[];
  /** 由旧词库题库迁移而来时保留来源，用于兼容旧题目墓碑 */
  originBookId?: string;
  createdAt: number;
  updatedAt: number;
}

// ============================================================
// 导出设置
// ============================================================

export interface CoverSettings {
  enabled: boolean;
  title: string;
  subtitle: string;
  author: string;
  dateText: string;
  style: "minimal" | "band" | "boxed" | "typewriter";
}

export interface IndexSettings {
  enabled: boolean;
  title: string;
  columns: number;
  showPageNumbers: boolean;
}

export interface FooterSettings {
  pageNumbers: boolean;
  text: string;
  bookName: boolean;
}

export interface GridSettings {
  columns: number;
  rows: number;
  showBorder: boolean;
  /** 网格模式下是否只显示「头部 + 首字段」的闪卡样式 */
  flashcard: boolean;
  /** 网格间距 mm（普通网格 4；闪卡主题 10） */
  gapMm: number;
}

export interface ExportSettings {
  paper: PaperId;
  customPaper?: { width: number; height: number };
  orientation: Orientation;
  margin: MarginSetting;
  tone: PaperTone;
  /** flow 模式列数（仿词典双栏） */
  columns: 1 | 2 | 3;
  columnGap: number;
  layout: "flow" | "grid";
  /** 分页模式：align=题头与页首对齐；continuous=连续填充（尽量占满每页） */
  paginationMode: "align" | "continuous";
  grid: GridSettings;
  cardStyle: CardStyle;
  fontFamily: "sans" | "serif";
  /** 0.85 – 1.3 */
  fontScale: number;
  lineHeight: number;
  accent: AccentId;
  /** flow 模式词条间距 mm */
  entryGap: number;
  /** notebook 风格：词条后留手写横线 */
  writingLines: number;
  showEntryNumber: boolean;
  continuationMark: boolean;
  /** sectionId -> 是否在导出中显示（覆盖 schema.visible） */
  sectionVisibility: Record<string, boolean>;
  /** 空字段是否隐藏（false 时显示字段名留白，便于手写式词卡） */
  hideEmpty: boolean;
  /** 导出字段小标题 */
  showSectionLabels: boolean;
  /** 词条排序：list=词库顺序，az=字母序，view=跟随列表视图 */
  sortMode: "list" | "az" | "view";
  headwordCase: "as-is" | "lower" | "upper" | "title";
  cover: CoverSettings;
  index: IndexSettings;
  footer: FooterSettings;
}

// ============================================================
// 应用设置
// ============================================================

/** 导出预设：命名的整套导出设置方案（全局共享，可跨词库套用；随跨端同步） */
export interface ExportPreset {
  id: string;
  name: string;
  settings: ExportSettings;
  createdAt: number;
  updatedAt: number;
}

/** 验证后的 GitHub 公开资料；访问令牌与刷新令牌不进入此结构。 */
export interface GitHubIdentity {
  githubId: string;
  login: string;
  displayName: string;
  avatarUrl?: string;
  connectedAt: number;
}

export interface AppSettings {
  theme: "light" | "dark" | "system";
  accent: AccentId;
  uiScale: number;
  sidebarCollapsed: boolean;
  lastBookId: string | null;
  /** 选择题直选键位（4 个字母；默认 WEIO，可切换 ABCD 或自定义；读取经 normalizeChoiceKeys） */
  choiceKeys?: string[];
  /** 关闭学习会话后的去向（默认词库页） */
  studyExit?: "book" | "learn" | "back";
  /** 公共 Word Quiz 题库提供方：官方 / 自定义 / 显式停用 */
  publicQuizBankMode?: PublicQuizBankProvider;
  /** 当前生效的公共题库 URL，保留旧版本兼容；停用或自定义非法时为空 */
  quizBankUrl?: string;
  /** 用户保存的自定义公共题库地址；切换到官方或停用时仍保留 */
  customQuizBankUrl?: string;
  /** 验证后的 GitHub 身份资料；显示名可修改，ID 与登录名来自令牌验证。 */
  githubIdentity?: GitHubIdentity;
  /** 每日有效提取目标档位：下限 / 目标 / 挑战 */
  goalTier?: "light" | "target" | "challenge";
  /** 是否显示连续学习天数；默认开 */
  streakEnabled?: boolean;
  /** 学习日界点（0–6 点）；默认凌晨 4 点 */
  dayBoundaryHour?: number;
  /** 最近一次本地修改时间（同步冲突按「较新变更胜」；0 / 缺省 = 从未改过） */
  updatedAt?: number;
}

// ============================================================
// 词库检索（Lookup）
// ============================================================

export type LookupKind = "freedict" | "localdict" | "http" | "ai" | "zerodict" | "youdao";

export interface LookupSourceConfig {
  id: string;
  kind: LookupKind;
  label: string;
  enabled: boolean;
  config: Record<string, string>;
}

export interface LocalDictMeta {
  id: string;
  name: string;
  source: string;
  count: number;
  importedAt: number;
  note?: string;
}

export interface LookupDraft {
  /** sectionKey -> 原始值（将由 Schema 类型归一化） */
  values: Record<string, unknown>;
  suggestedTags?: string[];
  schemaSections?: SectionDef[];
  /** 用于检索结果卡片预览的摘要信息 */
  summary?: {
    headword: string;
    phonetic?: string;
    posList?: string[];
    definitions?: string[];
  };
}

export interface LookupResult {
  sourceId: string;
  sourceLabel: string;
  kind: LookupKind;
  word: string;
  ok: boolean;
  draft?: LookupDraft;
  error?: string;
  tookMs: number;
  raw?: unknown;
  /** 结果来自本地缓存（可「重新检索」刷新） */
  fromCache?: boolean;
}

// ============================================================
// 导出文档（格式互操作）
// ============================================================

export const WULONVOCAB_FORMAT = "wulonvocab" as const;
export const WULONVOCAB_VERSION = 1 as const;

export interface WulonDoc {
  format?: typeof WULONVOCAB_FORMAT;
  version?: number;
  wordbook?: {
    name?: string;
    description?: string;
    tags?: string[];
    meta?: WordbookMetaInfo;
  };
  schema?: Schema | { sections: SectionDef[] };
  entries: unknown[];
}
