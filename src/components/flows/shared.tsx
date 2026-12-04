/**
 * Shared editor primitives used by both the linear-list and canvas
 * views of a flow.
 *
 * What lives here vs in flow-builder.tsx / flow-canvas.tsx:
 *   - Types and metadata that BOTH views need to render a node
 *     consistently (icon, label, color, 1-line summary).
 *   - Editing-only helpers (defaultConfigFor, slugify, uniqueNodeKey,
 *     BuilderState) stay in flow-builder.tsx until the canvas grows
 *     editing affordances — pulled across in the PR that adds them.
 *
 * Why .tsx and not .ts: NODE_META holds lucide icon components, which
 * are typed as React components; importing them from a .ts module
 * works at runtime but trips TypeScript's
 * `verbatimModuleSyntax`-related linting in some setups. Keeping the
 * file .tsx future-proofs it for inline JSX in node-card renderers.
 */

import {
  Flag,
  GitFork,
  Inbox,
  ListChecks,
  ListPlus,
  MessageCircle,
  Paperclip,
  PlayCircle,
  Tag,
  UserPlus,
  Workflow,
} from "lucide-react";
import { tStatic } from "@/lib/i18n/t";

// ============================================================
// Node-type union — single source of truth for every place the UI
// enumerates types (add menu, type pickers, switch statements). Kept
// in lockstep with `FlowNodeType` in src/lib/flows/types.ts (which
// drives the engine's exhaustiveness check); a divergence between the
// two is always a bug.
// ============================================================

export type NodeType =
  | "start"
  | "send_message"
  | "send_buttons"
  | "send_list"
  | "send_media"
  | "collect_input"
  | "condition"
  | "set_tag"
  | "handoff"
  | "end";

export interface BuilderNode {
  node_key: string;
  node_type: NodeType;
  config: Record<string, unknown>;
  /** Optional in v1 — defaults to 0 in the DB. Canvas view reads it
   *  to position nodes; list view ignores it. */
  position_x?: number;
  position_y?: number;
}

// ============================================================
// Per-node-type metadata used to render icons + labels everywhere
// the user sees a node summary.
// ============================================================

// `label` é traduzido na hora da leitura (getter), conforme o idioma da
// instalação. `slugBase` guarda o rótulo inglês original, usado só para
// gerar o node_key de um bloco novo — assim o identificador continua igual
// em qualquer idioma (ex.: "send_message", "if_else").
function nodeMeta(
  type: NodeType,
  slugBase: string,
  icon: typeof Workflow,
  color: string,
): { readonly label: string; slugBase: string; icon: typeof Workflow; color: string } {
  return {
    get label() {
      return tStatic(`flows.node.${type}`);
    },
    slugBase,
    icon,
    color,
  };
}

export const NODE_META: Record<
  NodeType,
  { readonly label: string; slugBase: string; icon: typeof Workflow; color: string }
> = {
  start: nodeMeta("start", "Start", PlayCircle, "text-emerald-400"),
  send_message: nodeMeta("send_message", "Send message", MessageCircle, "text-sky-400"),
  send_buttons: nodeMeta("send_buttons", "Send buttons", ListChecks, "text-primary"),
  send_list: nodeMeta("send_list", "Send list", ListPlus, "text-indigo-400"),
  send_media: nodeMeta("send_media", "Send media", Paperclip, "text-cyan-400"),
  collect_input: nodeMeta("collect_input", "Collect input", Inbox, "text-teal-400"),
  condition: nodeMeta("condition", "If / else", GitFork, "text-fuchsia-400"),
  set_tag: nodeMeta("set_tag", "Tag contact", Tag, "text-pink-400"),
  handoff: nodeMeta("handoff", "Handoff to agent", UserPlus, "text-amber-400"),
  end: nodeMeta("end", "End", Flag, "text-slate-400"),
};

// ============================================================
// Pure editing helpers — used by forms in both views.
// ============================================================

/**
 * Coerce an arbitrary string into a stable identifier (node_key,
 * reply_id, etc.). Lowercases, collapses non-alphanumerics into
 * single underscores, and trims leading/trailing underscores. Falls
 * back to `fallback` for inputs that reduce to an empty string.
 */
export function slugify(s: string, fallback: string): string {
  const cleaned = s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

// ============================================================
// Summary helpers — short, single-line content previews used in
// collapsed node cards (list view) and node tiles (canvas view).
// Returns null when there's nothing meaningful to show (start/end,
// or a freshly-added node with no fields filled in).
// ============================================================

export function truncate(s: string, max = 80): string {
  const clean = s.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1) + "…";
}

export function summarizeNode(node: BuilderNode): string | null {
  const cfg = node.config;
  switch (node.node_type) {
    case "start":
    case "end":
      return null;
    case "send_message": {
      const text = typeof cfg.text === "string" ? cfg.text : "";
      return text.length > 0 ? truncate(text) : null;
    }
    case "send_buttons": {
      const text = typeof cfg.text === "string" ? cfg.text : "";
      const buttons = Array.isArray(cfg.buttons)
        ? (cfg.buttons as Array<Record<string, unknown>>)
        : [];
      const titles = buttons
        .map((b) => (typeof b.title === "string" ? b.title : ""))
        .filter(Boolean)
        .join(" / ");
      if (text.length > 0) {
        return titles ? `${truncate(text, 40)} · ${truncate(titles, 35)}` : truncate(text);
      }
      return titles || null;
    }
    case "send_list": {
      const text = typeof cfg.text === "string" ? cfg.text : "";
      const sections = Array.isArray(cfg.sections)
        ? (cfg.sections as Array<Record<string, unknown>>)
        : [];
      const rowCount = sections.reduce<number>((sum, s) => {
        const rows = Array.isArray(s.rows) ? s.rows : [];
        return sum + rows.length;
      }, 0);
      const options = tStatic(
        rowCount === 1 ? "flows.sum.optionOne" : "flows.sum.optionOther",
        { n: rowCount },
      );
      if (text.length > 0) {
        return rowCount > 0
          ? `${truncate(text, 50)} · ${options}`
          : truncate(text);
      }
      return rowCount > 0
        ? `${options} ${tStatic(
            sections.length === 1
              ? "flows.sum.acrossSectionOne"
              : "flows.sum.acrossSectionOther",
            { n: sections.length },
          )}`
        : null;
    }
    case "send_media": {
      const mediaType =
        typeof cfg.media_type === "string" ? cfg.media_type : "";
      const filename = typeof cfg.filename === "string" ? cfg.filename : "";
      const url = typeof cfg.media_url === "string" ? cfg.media_url : "";
      const caption = typeof cfg.caption === "string" ? cfg.caption : "";
      const label =
        mediaType === "image" || mediaType === "video" || mediaType === "document"
          ? tStatic(`flows.sum.media.${mediaType}`)
          : mediaType
            ? mediaType.charAt(0).toUpperCase() + mediaType.slice(1)
            : tStatic("flows.sum.media.media");
      if (!url) return tStatic("flows.sum.noFile", { label });
      const name = filename || url.split("/").pop() || tStatic("flows.sum.file");
      return caption
        ? `${label}: ${truncate(name, 30)} · ${truncate(caption, 40)}`
        : `${label}: ${truncate(name, 60)}`;
    }
    case "collect_input": {
      const prompt = typeof cfg.prompt_text === "string" ? cfg.prompt_text : "";
      const varKey = typeof cfg.var_key === "string" ? cfg.var_key : "";
      if (prompt.length > 0) {
        return varKey ? `${truncate(prompt, 50)} → vars.${varKey}` : truncate(prompt);
      }
      return varKey ? `→ vars.${varKey}` : null;
    }
    case "condition": {
      const subjectKey =
        typeof cfg.subject_key === "string" ? cfg.subject_key : "";
      if (!subjectKey) return null;
      const subject =
        cfg.subject === "tag"
          ? "tag"
          : cfg.subject === "contact_field"
            ? "field"
            : "var";
      const subjectStr =
        subject === "tag"
          ? tStatic("flows.sum.hasTag", { tag: truncate(subjectKey, 24) })
          : `${tStatic(`flows.sum.subject.${subject}`)}.${subjectKey}`;
      const op =
        cfg.operator === "equals"
          ? "=="
          : cfg.operator === "contains"
            ? tStatic("flows.sum.op.contains")
            : cfg.operator === "present"
              ? tStatic("flows.sum.op.exists")
              : cfg.operator === "absent"
                ? tStatic("flows.sum.op.missing")
                : "";
      const value = typeof cfg.value === "string" ? cfg.value : "";
      const valStr =
        (cfg.operator === "equals" || cfg.operator === "contains") && value
          ? ` "${truncate(value, 20)}"`
          : "";
      return subject === "tag" ? subjectStr : `${subjectStr} ${op}${valStr}`;
    }
    case "set_tag": {
      const remove = cfg.mode === "remove";
      const tagId = typeof cfg.tag_id === "string" ? cfg.tag_id : "";
      // No tag name available without an async lookup here; show a
      // short prefix of the UUID so users can disambiguate between
      // multiple set_tag nodes at a glance.
      return tagId
        ? tStatic(remove ? "flows.sum.removeTag" : "flows.sum.addTag", {
            id: tagId.slice(0, 8),
          })
        : tStatic(remove ? "flows.sum.removeTagNone" : "flows.sum.addTagNone");
    }
    case "handoff": {
      const note = typeof cfg.note === "string" ? cfg.note : "";
      return note.length > 0 ? truncate(note) : null;
    }
  }
}
