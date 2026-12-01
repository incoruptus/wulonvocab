"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Copy, GripVertical, Layers, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AccentId, Entry, SectionDef, SectionType, Wordbook } from "@/lib/types";
import { ACCENTS } from "@/lib/paper";
import { isValueEmpty, SECTION_ICON_CHOICES, SECTION_TYPE_LIST, SECTIONS, sortSections } from "@/lib/sections";
import { SCHEMA_PRESETS } from "@/lib/presets";
import { normalizeExportSettings, themeCssVars } from "@/lib/export/themes";
import { SectionBlock, fontStackFor } from "@/components/export/blocks";
import { useAppStore } from "@/lib/store";
import { Input, Switch, SwitchRow } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Button, IconButton } from "@/components/ui/button";
import { Badge, Card, EmptyState } from "@/components/ui/misc";
import { Dialog, DialogBody, DialogFooter, DialogHeader, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/overlay";
import { SectionIcon } from "@/components/icon";
import { cx } from "@/lib/utils";

/* ---------------- 导出效果预览（B6） ---------------- */

const PREVIEW_IMG = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#e5e5e5"/><text x="80" y="52" font-size="14" text-anchor="middle" fill="#666">示例图</text></svg>',
)}`;

/** 每种字段类型的示例值（仅供字段设计的导出预览；纯数据，无 uid/时间） */
function sampleValueFor(section: SectionDef): unknown {
  switch (section.type) {
    case "text":
      return "示例：坚持是最短的路。";
    case "quote":
      return "山高路远，脚下先行。";
    case "tags":
      return ["核心", "考研"];
    case "list":
      return ["第一项", "第二项"];
    case "senses":
      return [
        {
          id: "demo-s1",
          pos: "v.",
          translation: "（示例）坚持；持续",
          definition: "to keep doing something despite difficulty",
          examples: [{ en: "Small steps every day.", zh: "每天一小步。" }],
          usage: "",
          patterns: [],
          synonyms: [],
          antonyms: [],
          collocations: [],
          notes: "",
        },
      ];
    case "examples":
      return [{ en: "Small steps every day.", zh: "每天一小步。" }];
    case "keyvalue":
      return [
        { key: "搭配", value: "take action" },
        { key: "反义", value: "give up" },
      ];
    case "transforms":
      return [{ label: "过去式", value: "persisted" }];
    case "table":
      return {
        columns: ["人称", "形式"],
        rows: [
          ["I", "go"],
          ["He", "goes"],
        ],
      };
    case "rating":
      return { value: 4, max: section.options.max ?? 5 };
    case "pronunciation":
      return { uk: "/pəˈsɪst/", us: "/pərˈsɪst/" };
    case "image":
      return [{ url: PREVIEW_IMG, caption: "图片：来自本机文件或链接" }];
    case "divider":
      return "";
    default:
      return "示例内容";
  }
}

/** lg 断点检测：桌面双栏「左选右编」；窄屏列表占满、点按进入全屏编辑 */
function useIsLg() {
  const [isLg, setIsLg] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    // rAF 回调内 setState，规避「effect 内同步 setState」
    const raf = requestAnimationFrame(() => setIsLg(mq.matches));
    const onChange = (e: MediaQueryListEvent) => setIsLg(e.matches);
    mq.addEventListener("change", onChange);
    return () => {
      cancelAnimationFrame(raf);
      mq.removeEventListener("change", onChange);
    };
  }, []);
  return isLg;
}

export function SchemaDesigner({ book }: { book: Wordbook }) {
  const addSection = useAppStore((s) => s.addSection);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [presetOpen, setPresetOpen] = useState(false);
  const isLg = useIsLg();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const sections = sortSections(book.schema.sections);
  const selected = sections.find((s) => s.id === selectedId) ?? null;
  const editing = sections.find((s) => s.id === editId) ?? null;

  /** 桌面：选中进右栏；窄屏：点入全屏编辑 */
  const selectField = (id: string) => {
    setSelectedId(id);
    if (!isLg) setEditId(id);
  };

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = sections.findIndex((s) => s.id === active.id);
    const to = sections.findIndex((s) => s.id === over.id);
    if (from < 0 || to < 0) return;
    useAppStore.getState().moveSection(book.id, from, to);
  };

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      {/* 字段列表：窄屏占满整屏（点按进编辑），桌面为左栏 */}
      <div className="flex min-h-0 w-full flex-1 flex-col lg:h-full lg:w-[380px] lg:flex-none lg:border-r lg:border-gray-300">
        <div className="flex items-center gap-2 border-b border-gray-300 p-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="flex-1">
                <Plus className="size-3.5" /> 添加字段
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-[60vh] w-64 overflow-y-auto scroll-thin">
              <DropdownMenuLabel>选择字段类型</DropdownMenuLabel>
              {SECTION_TYPE_LIST.map((t) => {
                const def = SECTIONS[t];
                return (
                  <DropdownMenuItem
                    key={t}
                    onSelect={() => {
                      const sec = addSection(book.id, { type: t as SectionType });
                      if (sec) selectField(sec.id);
                    }}
                  >
                    <SectionIcon name={def.icon} className="size-3.5 shrink-0" />
                    <span className="min-w-0">
                      <span className="block font-medium">{def.label}</span>
                      <span className="block line-clamp-2 text-[11px] leading-snug text-gray-700">{def.hint}</span>
                    </span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="secondary" size="sm" onClick={() => setPresetOpen(true)}>
            <Layers className="size-3.5" /> 模板
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2 scroll-thin">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              {sections.map((section) => (
                <SortableFieldRow
                  key={section.id}
                  section={section}
                  book={book}
                  active={section.id === selectedId}
                  onSelect={() => selectField(section.id)}
                />
              ))}
            </SortableContext>
          </DndContext>
          {sections.length === 0 ? (
            <EmptyState
              icon={<Plus className="size-4" />}
              title="字段表为空"
              desc="从添加单个字段或套用一套预设模板开始，亲手设计出你心仪的词卡结构吧。"
              action={
                <Button size="sm" onClick={() => setPresetOpen(true)}>
                  应用模板
                </Button>
              }
            />
          ) : null}
        </div>
      </div>

      {/* 字段配置（桌面右栏；窄屏走全屏编辑对话框） */}
      <div className="hidden min-w-0 flex-1 overflow-y-auto scroll-thin lg:block">
        {selected ? (
          <FieldConfig key={selected.id} book={book} section={selected} onDeleted={() => setSelectedId(null)} />
        ) : (
          <EmptyState
            icon={<Layers className="size-4" />}
            title="选择一个字段进行配置"
            desc="字段的名称、图标、颜色和显示选项都由你随心修改。想要调整顺序的话，按住左边的列表直接上下拖动就好了。"
          />
        )}
      </div>

      {/* 窄屏：点入全屏编辑 */}
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(v) => {
          if (!v) setEditId(null);
        }}
        mobileFull
      >
        {editing ? (
          <>
            <DialogHeader title={editing.label} desc={SECTIONS[editing.type].hint} />
            <DialogBody className="space-y-5 px-4 py-4 sm:px-5">
              <FieldConfig
                key={editing.id}
                book={book}
                section={editing}
                embedded
                onDeleted={() => {
                  setSelectedId(null);
                  setEditId(null);
                }}
              />
            </DialogBody>
          </>
        ) : null}
      </Dialog>

      <PresetDialog book={book} open={presetOpen} onOpenChange={setPresetOpen} />
    </div>
  );
}

/* ---------------- 可拖拽字段行 ---------------- */

function SortableFieldRow({
  section,
  book,
  active,
  onSelect,
}: {
  section: SectionDef;
  book: Wordbook;
  active: boolean;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: section.id });
  const def = SECTIONS[section.type];
  const filled = useMemo(
    () => book.entries.filter((e) => !isValueEmpty(section.type, e.values[section.key])).length,
    [book.entries, section],
  );
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx(
        "group flex items-center gap-1 rounded-lg px-3 py-2 transition-colors",
        active ? "bg-blue-100/80" : "hover:bg-gray-100/80",
        isDragging && "z-10 opacity-90 shadow-geist-lg",
      )}
      onClick={onSelect}
    >
      <button
        type="button"
        aria-label="拖动排序"
        className={cx(
          // xs 规格（24px）的拖动柄：紧凑行内工具、触屏可抓；桌面悬停/聚焦或触屏常显
          "grid size-6 shrink-0 cursor-grab place-items-center rounded-md text-gray-600 transition-opacity active:cursor-grabbing",
          "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 pointer-coarse:opacity-100",
        )}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-3.5" />
      </button>
      <SectionIcon name={section.icon} className="ml-0.5 size-3.5 shrink-0 text-gray-900" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="t-label-14 truncate font-medium text-gray-1000">{section.label}</span>
          {!section.visible ? <span className="text-[10px] text-amber-900">隐藏</span> : null}
        </div>
        <div className="t-label-12 truncate text-gray-700">
          {section.type === "divider" ? `${def.label} · ${section.key}` : `${def.label} · ${section.key} · ${filled}/${book.entries.length} 已填`}
        </div>
      </div>
      {/* 右侧控件组：开关与更多菜单共用一条中线；flex 包裹避免基线盒垫高开关 */}
      <div className="ml-2 flex shrink-0 items-center gap-2">
        <div className="flex items-center" onClick={(e) => e.stopPropagation()}>
          <Switch
            checked={section.visible}
            onCheckedChange={(v) => useAppStore.getState().updateSection(book.id, section.id, { visible: v })}
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              label="字段操作"
              size="xs"
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-sm:opacity-100 pointer-coarse:opacity-100"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="text-[14px] leading-none">⋯</span>
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => useAppStore.getState().duplicateSection(book.id, section.id)}>
              <Copy className="size-3.5" /> 复制字段
            </DropdownMenuItem>
            <DropdownMenuItem
              danger
              onSelect={() => {
                useAppStore.getState().removeSection(book.id, section.id);
                toast.success(`已删除字段「${section.label}」`, { description: "就算删掉了字段，词条里原有的数据也依然安全地收在「未定义字段」里。什么时候又需要它了，随时可以重新提拔回来哦。" });
              }}
            >
              <Trash2 className="size-3.5" /> 删除字段
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

/* ---------------- 字段配置面板 ---------------- */

function FieldConfig({
  book,
  section,
  onDeleted,
  embedded = false,
}: {
  book: Wordbook;
  section: SectionDef;
  onDeleted: () => void;
  /** 全屏编辑（DialogBody 内）模式：标题由 DialogHeader 承担，本组件不再重复 */
  embedded?: boolean;
}) {
  const previewSettings = useMemo(() => normalizeExportSettings(book.exportSettings), [book.exportSettings]);
  const demoEntry: Entry = useMemo(
    () => ({
      id: "preview",
      headword: "sample",
      tags: [],
      status: "new",
      starred: false,
      createdAt: 0,
      updatedAt: 0,
      values: { [section.key]: sampleValueFor(section) },
    }),
    [section],
  );
  const updateSection = useAppStore((s) => s.updateSection);
  const removeSection = useAppStore((s) => s.removeSection);
  const renameSectionKey = useAppStore((s) => s.renameSectionKey);
  const def = SECTIONS[section.type];
  const [label, setLabel] = useState(section.label);
  const [keyDraft, setKeyDraft] = useState(section.key);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const filled = book.entries.filter((e) => !isValueEmpty(section.type, e.values[section.key])).length;

  return (
    <div className={cx("space-y-5", embedded ? "p-0" : "p-5")}>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="blue" size="sm">
              {def.label}
            </Badge>
            {section.builtin ? (
              <Badge variant="gray" size="sm">
                模板内置
              </Badge>
            ) : null}
          </div>
          <Button variant="secondary" size="sm" className="text-red-900" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="size-3.5" /> 删除
          </Button>
        </div>
      ) : (
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <SectionIcon name={section.icon} className="size-4 text-gray-900" />
              <h2 className="t-h-16">{section.label}</h2>
              <Badge variant="blue" size="sm">
                {def.label}
              </Badge>
              {section.builtin ? (
                <Badge variant="gray" size="sm">
                  模板内置
                </Badge>
              ) : null}
            </div>
            <p className="t-label-13 mt-1 text-gray-800">{def.hint}</p>
          </div>
          <Button variant="secondary" size="sm" className="text-red-900" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="size-3.5" /> 删除
          </Button>
        </div>
      )}

      <Card className="space-y-3">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="space-y-1.5">
            <div className="t-label-13 font-medium text-gray-900">显示名称</div>
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onBlur={() => {
                if (label.trim() && label !== section.label) updateSection(book.id, section.id, { label: label.trim() });
              }}
            />
          </div>
          <div className="space-y-1.5">
            <div className="t-label-13 font-medium text-gray-900">数据键 (key)</div>
            <Input
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              onBlur={() => {
                const next = keyDraft.trim();
                if (!next || next === section.key) {
                  setKeyDraft(section.key);
                  return;
                }
                const ok = renameSectionKey(book.id, section.id, next);
                if (!ok) {
                  toast.error("键名冲突（已有同名字段或词条数据），已还原");
                  setKeyDraft(section.key);
                } else {
                  toast.success(`数据键已重命名为 ${next}`, { description: "现有词条数据已同步迁移。" });
                }
              }}
              className="t-mono-13"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="t-label-13 font-medium text-gray-900">说明（展示在编辑器提示中）</div>
          <Input
            value={section.description ?? ""}
            onChange={(e) => updateSection(book.id, section.id, { description: e.target.value })}
            placeholder={def.hint}
          />
        </div>

        <div className="space-y-2">
          <div className="t-label-13 font-medium text-gray-900">图标</div>
          <div className="flex flex-wrap gap-1">
            {SECTION_ICON_CHOICES.map((name) => (
              <button
                key={name}
                type="button"
                title={name}
                onClick={() => updateSection(book.id, section.id, { icon: name })}
                className={cx(
                  "grid size-7 place-items-center rounded-md transition-colors",
                  section.icon === name ? "bg-gray-1000 text-background-100" : "bg-gray-100 text-gray-900 hover:bg-gray-200",
                )}
              >
                <SectionIcon name={name} className="size-3.5" />
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="t-label-13 font-medium text-gray-900">强调色</div>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(ACCENTS) as AccentId[]).map((id) => (
              <button
                key={id}
                type="button"
                title={ACCENTS[id].name}
                onClick={() => updateSection(book.id, section.id, { color: section.color === id ? undefined : id })}
                className={cx(
                  "size-6 rounded-full transition-transform hover:scale-110",
                  section.color === id ? "ring-2 ring-gray-1000 ring-offset-2 ring-offset-background-100" : "shadow-geist-border",
                )}
                style={{ background: ACCENTS[id].hex }}
              />
            ))}
          </div>
          <p className="t-label-12 text-gray-700">为字段单独设置强调色之后，它在标签和标记上就会盖过全局的导出主题色，展现出自己独特的色彩。</p>
        </div>

        <SwitchRow
          label="在导出中显示"
          hint="也可在导出工作室中逐项覆盖"
          checked={section.visible}
          onCheckedChange={(v) => updateSection(book.id, section.id, { visible: v })}
        />
      </Card>

      {def.optionFields.length ? (
        <Card className="space-y-3">
          <div className="t-h-14">显示选项</div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 lg:grid-cols-2">
            {def.optionFields.map((of) => {
              const raw = (section.options as Record<string, unknown>)[of.key];
              if (of.kind === "switch") {
                return (
                  <SwitchRow
                    key={of.key}
                    label={of.label}
                    checked={Boolean(raw ?? (def.defaults as Record<string, unknown>)[of.key])}
                    onCheckedChange={(v) => updateSection(book.id, section.id, { options: { [of.key]: v } })}
                  />
                );
              }
              if (of.kind === "select") {
                return (
                  <div key={of.key} className="space-y-1.5">
                    <div className="t-label-13 text-gray-900">{of.label}</div>
                    <Select
                      value={String(raw ?? (def.defaults as Record<string, unknown>)[of.key] ?? "")}
                      onValueChange={(v) => updateSection(book.id, section.id, { options: { [of.key]: v } })}
                      options={(of.options ?? []).map((opt) => ({ value: opt.value, label: opt.label }))}
                    />
                  </div>
                );
              }
              return (
                <div key={of.key} className="space-y-1.5">
                  <div className="t-label-13 text-gray-900">{of.label}</div>
                  <Input
                    type={of.kind === "number" ? "number" : "text"}
                    value={String(raw ?? (def.defaults as Record<string, unknown>)[of.key] ?? "")}
                    onChange={(e) =>
                      updateSection(book.id, section.id, {
                        options: { [of.key]: of.kind === "number" ? Number(e.target.value) : e.target.value },
                      })
                    }
                  />
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* 导出效果预览（B6）：按导出卡片样式实时渲染本字段 */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="t-h-14">导出效果预览</div>
          {!section.visible ? (
            <Badge variant="amber" size="sm">
              当前导出中隐藏
            </Badge>
          ) : null}
        </div>
        <div className={cx(!section.visible && "opacity-45")}>
          <div
            className="wv-card rounded-xl bg-white p-4 shadow-geist-md"
            style={{
              fontSize: "12pt",
              ...themeCssVars(previewSettings.cardStyle),
              fontFamily: fontStackFor(previewSettings.fontFamily),
            }}
          >
            <SectionBlock entry={demoEntry} section={section} ctx={{ settings: previewSettings, schema: book.schema }} />
          </div>
        </div>
        <p className="t-label-12 text-gray-700">
          这里是严格按照导出卡片的真实样式来渲染的。无论是整行还是并排、强调色还是显示选项，只要改一下就能立刻看到效果。预览用的示例内容绝对不会偷偷写进你的真实词条里，尽管放心哦。
        </p>
      </Card>

      <div className="t-label-12 text-gray-700">
        {section.type === "divider" ? "装饰字段：不参与数据统计" : `已填写 ${filled} / ${book.entries.length} 个词条`}
      </div>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogHeader
          title="删除字段"
          desc={`「${section.label}」将从字段表移除${filled ? `；已有 ${filled} 个词条填写了该字段，数据不会丢失，会进入「未定义字段」区域` : ""}。`}
        />
        <DialogFooter>
          <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
            取消
          </Button>
          <Button
            variant="error"
            onClick={() => {
              removeSection(book.id, section.id);
              setDeleteOpen(false);
              onDeleted();
              toast.success("字段已删除");
            }}
          >
            确认删除
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}

/* ---------------- 模板对话框 ---------------- */

function PresetDialog({ book, open, onOpenChange }: { book: Wordbook; open: boolean; onOpenChange: (v: boolean) => void }) {
  const applyPreset = useAppStore((s) => s.applyPreset);
  const [presetId, setPresetId] = useState(SCHEMA_PRESETS[0].id);
  const preset = SCHEMA_PRESETS.find((p) => p.id === presetId)!;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} widthClass="max-w-2xl">
      <DialogHeader title="字段模板" desc="准备套用预设结构了哟。选择「替换」会撤下现有的字段（里面的数据依然完好留存着，尽管放心），选择「合并」则只会贴心地为你补上目前还缺着的字段。" />
      <DialogBody className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SCHEMA_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPresetId(p.id)}
              className={cx(
                "rounded-xl p-3 text-left transition-colors",
                presetId === p.id ? "bg-blue-100 shadow-geist-border" : "bg-background-200 hover:bg-gray-100",
              )}
            >
              <div className="flex items-center gap-2">
                <span className="t-h-14">{p.name}</span>
                {p.id === presetId ? <Badge variant="blue" size="sm">已选</Badge> : null}
              </div>
              <p className="t-label-12 mt-1 text-gray-800">{p.description}</p>
              <div className="t-label-12 mt-2 flex flex-wrap gap-1">
                {p.build().sections.slice(0, 6).map((s) => (
                  <span key={s.key} className="rounded bg-background-100 px-1.5 py-0.5 text-gray-900">
                    {s.label}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>
        <FieldSummary presetId={presetId} />
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          取消
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            applyPreset(book.id, presetId, "merge");
            onOpenChange(false);
            toast.success(`已合并模板「${preset.name}」（保留现有字段）`);
          }}
        >
          合并（保留现有）
        </Button>
        <Button
          onClick={() => {
            applyPreset(book.id, presetId, "replace");
            onOpenChange(false);
            toast.success(`已应用模板「${preset.name}」`, { description: "词条数据保持不变，可随时切回。" });
          }}
        >
          替换结构
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

function FieldSummary({ presetId }: { presetId: string }) {
  const preset = SCHEMA_PRESETS.find((p) => p.id === presetId);
  if (!preset) return null;
  const schema = preset.build();
  return (
    <div className="rounded-lg bg-background-200 p-3">
      <div className="t-label-12 mb-1.5 text-gray-800">该模板包含 {schema.sections.length} 个字段：</div>
      <div className="flex flex-wrap gap-1.5">
        {schema.sections.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1 rounded-full bg-background-100 px-2 py-0.5 text-[12px] shadow-geist-border">
            <SectionIcon name={s.icon} className="size-3" /> {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}
