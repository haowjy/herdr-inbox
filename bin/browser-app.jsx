import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  ACTION_STEPS,
  Renderer,
  createLibrary,
  defineComponent,
  useIsStreaming,
  useStateField,
  useTriggerAction,
} from "@openuidev/react-lang";
import { z } from "zod";
import { renderMermaidSVG } from "beautiful-mermaid";
import {
  Button as OpenUIButton,
  IconButton as OpenUIIconButton,
  IconWrapper,
  RadioGroup as OpenUIRadioGroup,
  RadioItem as OpenUIRadioItem,
  ThemeProvider,
  useSystemThemeMode,
  useTheme,
} from "@openuidev/react-ui";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import {
  analyzeControls,
  buildFormPayload,
  extractButtonAction,
  formatAnswers,
  formatDuration,
  parentPageId,
  parseDashboardLink,
} from "../mods/openui-dashboard/core.js";

const DOCK_ROWS = 6;
const DOCK_ROW_H = 29; // 28px row + 1px gap
const DOCK_LIST_EXTRA = 3; // 4px bottom padding minus the last row gap

function isExternalOrDataUrl(src) {
  return /^(?:https?:|data:|blob:|\/files\/)/i.test(src);
}

function resolvePageAsset(pageId, src) {
  if (typeof src !== "string") return src;
  const trimmed = src.trim();
  if (!trimmed || !pageId || isExternalOrDataUrl(trimmed)) return trimmed;
  const rel = trimmed.replace(/^\.\//, "").replace(/^\/+/, "");
  const encodedPath = rel
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/files/${encodeURIComponent(pageId)}/${encodedPath}`;
}

function rewriteImageProps(typeName, props, pageId) {
  if (!props || typeof props !== "object") return props;
  if (typeName === "Image" || typeName === "ImageBlock" || typeName === "ImageText" || typeName === "ImageTextLarge") {
    if (typeof props.src === "string" && props.src && !isExternalOrDataUrl(props.src)) {
      return { ...props, src: resolvePageAsset(pageId, props.src) };
    }
    return props;
  }
  if (typeName === "ImageGallery" && Array.isArray(props.images)) {
    return {
      ...props,
      images: props.images.map((img) =>
        img && typeof img.src === "string" ? { ...img, src: resolvePageAsset(pageId, img.src) } : img,
      ),
    };
  }
  if (typeName === "ListBlock" && Array.isArray(props.items)) {
    return {
      ...props,
      items: props.items.map((item) => {
        const img = item?.props?.image;
        if (img && typeof img.src === "string" && !isExternalOrDataUrl(img.src)) {
          return {
            ...item,
            props: { ...item.props, image: { ...img, src: resolvePageAsset(pageId, img.src) } },
          };
        }
        return item;
      }),
    };
  }
  if ((typeName === "VisualCardBlock" || typeName === "ContextCardBlock") && Array.isArray(props.items)) {
    return {
      ...props,
      items: props.items.map((item) => {
        const bg = item?.props?.bgImageSrc;
        if (typeof bg === "string" && bg && !isExternalOrDataUrl(bg)) {
          return {
            ...item,
            props: { ...item.props, bgImageSrc: resolvePageAsset(pageId, bg) },
          };
        }
        return item;
      }),
    };
  }
  return props;
}

const IMAGE_COMPONENT_TYPES = new Set([
  "Image",
  "ImageBlock",
  "ImageGallery",
  "ImageText",
  "ImageTextLarge",
  "ListBlock",
  "VisualCardBlock",
  "ContextCardBlock",
]);

function hasNonAssistantSteps(action) {
  if (!action || !Array.isArray(action.steps)) return false;
  return action.steps.some(
    (s) => s && s.type !== ACTION_STEPS.ToAssistant && s.type !== ACTION_STEPS.OpenUrl,
  );
}

// ── Dashboard React Contexts for Library Wrappers ──

const DashboardPageContext = createContext(null);
const DashboardFormContext = createContext(null);
const DashboardButtonsContext = createContext(null);

function useControlKey(bindSource) {
  const dash = useContext(DashboardPageContext);
  return dash?.analysis?.controlsBySource.get(bindSource?.()["data-openui-source"]);
}

function indexControls(root, source) {
  const analysis = analyzeControls(root, source);
  analysis.controlsBySource = new Map();
  analysis.nodesByControl = new Map();
  function walk(value) {
    if (!value || typeof value !== "object") return;
    if (value.type === "element") {
      const key = analysis.nodeToControlKey.get(value);
      if (key) {
        analysis.controlsBySource.set(value.statementId ?? value.componentId, key);
        analysis.nodesByControl.set(key, value);
      }
    }
    for (const child of Object.values(value)) walk(child);
  }
  walk(root);
  return analysis;
}

function identifyAction(action, key) {
  if (!key) return action;
  if (!Array.isArray(action.steps)) {
    return { ...action, params: { ...action.params, context: key } };
  }
  return {
    ...action,
    steps: action.steps.map((step) => step.type === ACTION_STEPS.ToAssistant
      ? { ...step, context: key }
      : step),
  };
}

function MermaidDiagramView({ props }) {
  const code = String(props?.code ?? "").replace(/\\n/g, "\n").trim();
  const title = String(props?.title ?? "").trim();

  const { theme } = useTheme();
  const bg = theme.foreground;
  const fg = theme.textNeutralPrimary;
  const accent = theme.interactiveAccentDefault;
  const muted = theme.textNeutralSecondary;
  const surface = theme.sunk;
  const [failedSrc, setFailedSrc] = useState(null);

  const result = useMemo(() => {
    if (!code) return { error: "Empty Mermaid diagram" };
    try {
      const svg = renderMermaidSVG(code, {
        bg, fg, accent, muted, surface,
        border: `color-mix(in srgb, ${fg} 18%, ${bg})`,
        transparent: true,
      }).replace(/@import\s+url\([^)]*\)\s*;?/gi, "");
      // An SVG image cannot execute script or load external resources in the
      // dashboard, and its fragment IDs and stylesheet stay inside the image.
      return { src: `data:image/svg+xml,${encodeURIComponent(svg)}` };
    } catch (err) {
      const msg = String(err?.message || err || "Mermaid render failed").split(/\r?\n/)[0].trim();
      return { error: msg };
    }
  }, [code, bg, fg, accent, muted, surface]);
  const error = result.error || (failedSrc === result.src ? "The renderer produced an invalid image" : null);

  if (error) {
    return (
      <div className="od-mermaid-err-wrap">
        {title ? <div className="od-mermaid-title">{title}</div> : null}
        <div className="od-mermaid-err">Mermaid render failed: {error}</div>
        {code ? (
          <pre className="od-mermaid-code">
            <code>{code}</code>
          </pre>
        ) : null}
      </div>
    );
  }

  return (
    <figure className="od-mermaid">
      {title ? <figcaption className="od-mermaid-title">{title}</figcaption> : null}
      <div className="od-mermaid-svg">
        <img src={result.src} alt={title || "Mermaid diagram"} onError={() => setFailedSrc(result.src)} />
      </div>
    </figure>
  );
}

function buildDashboardLibrary() {
  const baseComponents = Object.values(openuiLibrary.components);

  const wrapped = baseComponents.map((comp) => {
    const name = comp.name;

    if (name === "RadioGroup") {
      return {
        ...comp,
        component: function DashboardRadioGroup({ props, bindSource }) {
          const isStreaming = useIsStreaming();
          const dash = useContext(DashboardPageContext);
          const field = useStateField(props.name, props.value);
          const items = Array.isArray(props.items) ? props.items : [];
          const ctrlKey = useControlKey(bindSource);
          if (!items.length) return null;

          // Visual state equals staged state: never preselect props.defaultValue.
          const stagedEntry = ctrlKey ? dash?.staged?.get(ctrlKey) : null;
          const value = stagedEntry?.choiceValue ?? "";

          return (
            <OpenUIRadioGroup
              name={ctrlKey || field.name}
              value={value}
              onValueChange={(val) => {
                if (field.isReactive) field.setValue(val);
                if (ctrlKey && dash?.onRadioPick) {
                  dash.onRadioPick(ctrlKey, val);
                }
              }}
              disabled={isStreaming}
            >
              {items.map((item, i) => (
                <OpenUIRadioItem
                  key={item?.props?.value ?? i}
                  value={item?.props?.value ?? ""}
                  label={item?.props?.label}
                  description={item?.props?.description || ""}
                />
              ))}
            </OpenUIRadioGroup>
          );
        },
      };
    }

    if (name === "Form") {
      const OrigForm = comp.component;
      return {
        ...comp,
        component: function DashboardForm(renderProps) {
          const formKey = useControlKey(renderProps.bindSource);
          const ctxVal = useMemo(() => ({ formKey }), [formKey]);
          return (
            <DashboardFormContext.Provider value={ctxVal}>
              <OrigForm {...renderProps} props={{ ...renderProps.props, name: formKey }} />
            </DashboardFormContext.Provider>
          );
        },
      };
    }

    if (name === "Buttons") {
      const OrigButtons = comp.component;
      return {
        ...comp,
        component: function DashboardButtons(renderProps) {
          const buttonsKey = useControlKey(renderProps.bindSource);
          return (
            <DashboardButtonsContext.Provider value={buttonsKey}>
              <OrigButtons {...renderProps} />
            </DashboardButtonsContext.Provider>
          );
        },
      };
    }

    if (name === "DatePicker") {
      const OrigDatePicker = comp.component;
      return {
        ...comp,
        component: function DashboardDatePicker(renderProps) {
          const { props } = renderProps;
          // Lang pages use ISO day strings; React UI's calendar expects local Dates.
          const date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
            ? new Date(`${value}T00:00:00`)
            : value;
          const value = props.mode === "range" && props.value && typeof props.value === "object"
            ? { from: date(props.value.from), to: date(props.value.to) }
            : date(props.value);
          return <OrigDatePicker {...renderProps} props={{ ...props, value }} />;
        },
      };
    }

    if (name === "EditableTable") {
      const OrigTable = comp.component;
      return {
        ...comp,
        component: function DashboardTable(renderProps) {
          const key = useControlKey(renderProps.bindSource);
          return <OrigTable {...renderProps} props={{ ...renderProps.props, name: key ?? renderProps.props.name }} />;
        },
      };
    }

    if (name === "Button") {
      const variantMap = {
        primary: "primary",
        secondary: "secondary",
        ghost: "tertiary",
        tertiary: "tertiary",
      };
      return {
        ...comp,
        component: function DashboardButton({ props, bindSource }) {
          const isStreaming = useIsStreaming();
          const triggerAction = useTriggerAction();
          const dash = useContext(DashboardPageContext);
          const formCtx = useContext(DashboardFormContext);
          const buttonsKey = useContext(DashboardButtonsContext);
          const buttonKey = useControlKey(bindSource);

          const label = String(props.label ?? "");
          const act = extractButtonAction({ typeName: "Button", props });
          const isOpenUrl = act.kind === "open_url";
          const disabledByQuestionForm = Boolean(formCtx && !formCtx.formKey);
          const ctrlKey =
            !formCtx && !isOpenUrl
              ? buttonsKey ?? buttonKey
              : null;
          const isSelected = Boolean(ctrlKey && dash?.staged?.get(ctrlKey)?.message === act.message);

          const handleClick = () => {
            if (disabledByQuestionForm) return;
            if (isOpenUrl) {
              dash?.onOpenUrl?.(act.url);
              return;
            }
            if (formCtx?.formKey) {
              dash?.onFormSubmit?.(formCtx.formKey, act);
              if (hasNonAssistantSteps(props.action)) {
                triggerAction(label, formCtx.formKey, props.action);
              }
              return;
            }
            if (ctrlKey) {
              dash?.onButtonToggle?.(ctrlKey, act.label || label, act.message);
            }
            if (hasNonAssistantSteps(props.action)) {
              triggerAction(label, undefined, props.action);
            }
          };

          return (
            <OpenUIButton
              variant={variantMap[props.variant] || "primary"}
              size={props.size || "medium"}
              buttonType={props.type}
              disabled={isStreaming || disabledByQuestionForm}
              className={isSelected ? "od-btn-staged" : undefined}
              aria-pressed={ctrlKey ? isSelected : undefined}
              onClick={handleClick}
            >
              {label}
            </OpenUIButton>
          );
        },
      };
    }

    if (name === "IconButton") {
      return {
        ...comp,
        component: function DashboardIconButton({ props, bindSource }) {
          const isStreaming = useIsStreaming();
          const triggerAction = useTriggerAction();
          const dash = useContext(DashboardPageContext);
          const formCtx = useContext(DashboardFormContext);
          const buttonsKey = useContext(DashboardButtonsContext);
          const buttonKey = useControlKey(bindSource);

          const label = String(props.name ?? "Action");
          const act = extractButtonAction({ typeName: "IconButton", props });
          const isOpenUrl = act.kind === "open_url";
          const disabledByQuestionForm = Boolean(formCtx && !formCtx.formKey);
          const ctrlKey =
            !formCtx && !isOpenUrl
              ? buttonsKey ?? buttonKey
              : null;
          const isSelected = Boolean(ctrlKey && dash?.staged?.get(ctrlKey)?.message === act.message);

          const handleClick = () => {
            if (disabledByQuestionForm) return;
            if (isOpenUrl) {
              dash?.onOpenUrl?.(act.url);
              return;
            }
            if (formCtx?.formKey) {
              dash?.onFormSubmit?.(formCtx.formKey, act);
              if (hasNonAssistantSteps(props.action)) {
                triggerAction(label, formCtx.formKey, props.action);
              }
              return;
            }
            if (ctrlKey) {
              dash?.onButtonToggle?.(ctrlKey, act.label || label, act.message);
            }
            if (hasNonAssistantSteps(props.action)) {
              triggerAction(label, undefined, props.action);
            }
          };

          return (
            <OpenUIIconButton
              icon={
                props.icon?.props?.name ? (
                  <IconWrapper name={props.icon.props.name} category={props.icon.props.category} />
                ) : null
              }
              variant={props.variant ?? "secondary"}
              size={props.size ?? "medium"}
              shape={props.shape ?? "square"}
              disabled={isStreaming || disabledByQuestionForm}
              className={isSelected ? "od-btn-staged" : undefined}
              aria-label={label}
              aria-pressed={ctrlKey ? isSelected : undefined}
              onClick={handleClick}
            />
          );
        },
      };
    }

    if (IMAGE_COMPONENT_TYPES.has(name) || name.endsWith("CardBlock")) {
      const OrigComp = comp.component;
      return {
        ...comp,
        component: function DashboardContent(renderProps) {
          const dash = useContext(DashboardPageContext);
          const key = useControlKey(renderProps.bindSource);
          let props = rewriteImageProps(name, renderProps.props, dash?.pageId);
          if (props.action) props = { ...props, action: identifyAction(props.action, key) };
          if (name === "ListBlock" && Array.isArray(props.items)) {
            props = {
              ...props,
              items: props.items.map((item) => {
                if (!item?.props?.action) return item;
                const itemKey = dash?.analysis?.controlsBySource.get(item.statementId ?? item.componentId);
                return { ...item, props: { ...item.props, action: identifyAction(item.props.action, itemKey) } };
              }),
            };
          }
          return <OrigComp {...renderProps} props={props} />;
        },
      };
    }

    return comp;
  });

  const mermaidComp = defineComponent({
    name: "MermaidDiagram",
    props: z.object({
      code: z.string(),
      title: z.string().optional(),
    }),
    description: "Renders a Mermaid diagram.",
    component: MermaidDiagramView,
  });

  return createLibrary({
    root: "Stack",
    components: [...wrapped, mermaidComp],
  });
}

const dashboardLibrary = buildDashboardLibrary();

// ── Utilities ──

function ageStr(ms) {
  return ms ? formatDuration(Math.max(0, Date.now() - ms), { subMinute: "<1m" }) : "";
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

function extractFormValuesFromSnapshot(formEntry) {
  const out = new Map();
  if (!formEntry || typeof formEntry !== "object") return out;
  for (const [fieldName, fieldObj] of Object.entries(formEntry)) {
    if (!fieldObj || typeof fieldObj !== "object" || !("value" in fieldObj)) continue;
    const { value } = fieldObj;
    const isoDay = (date) => [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    if (value instanceof Date) out.set(fieldName, isoDay(value));
    else if (value?.from instanceof Date || value?.to instanceof Date) {
      out.set(fieldName, [value.from, value.to].filter(Boolean).map(isoDay).join(" to "));
    } else out.set(fieldName, value);
  }
  return out;
}

function stableJson(val) {
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

// ── Main App ──

function DashboardApp() {
  const systemMode = useSystemThemeMode();
  const [data, setData] = useState({ pages: [], pagesDir: "", manualPath: "" });
  const [selectedId, setSelectedId] = useState(null);

  // Per-page client state (kept in Maps/state so switching pages preserves drafts)
  const [stagedByPage, setStagedByPage] = useState(() => new Map()); // pageId -> Map(ctrlKey, item)
  const [detailsByPage, setDetailsByPage] = useState(() => new Map()); // pageId -> Map(ctrlKey, text)
  const [noteByPage, setNoteByPage] = useState(() => new Map()); // pageId -> string
  const [composerTargetByPage, setComposerTargetByPage] = useState(() => new Map()); // pageId -> ctrlKey | null
  const [dockOpenByPage, setDockOpenByPage] = useState(() => new Map()); // pageId -> boolean
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedAnswers, setCopiedAnswers] = useState(false);

  // Live parsed analysis per page (updated from Renderer's onParseResult or server fallback)
  const [analysisByPage, setAnalysisByPage] = useState(() => new Map());
  const prevFormSnapshotsRef = useRef(new Map()); // pageId -> Map(formName, json)
  const snapshotsRef = useRef(new Map()); // pageId -> last OpenUI state

  const composerRef = useRef(null);
  const selectedRowRef = useRef(null);
  const copiedTimerRef = useRef(null);

  // Sync dark/light class on documentElement for shell chrome CSS
  useEffect(() => {
    document.documentElement.dataset.theme = systemMode;
  }, [systemMode]);

  // Fetch pages + SSE subscription
  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/pages");
      const next = await res.json();
      setData(next);
      setSelectedId((prev) => {
        if (prev && (next.pages || []).some((p) => p.pageId === prev)) return prev;
        return next.pages?.[0]?.pageId ?? null;
      });
      // Prune staged/details for controls removed or changed on refresh
      setStagedByPage((prev) => {
        let changed = false;
        const copy = new Map(prev);
        for (const p of next.pages || []) {
          const staged = copy.get(p.pageId);
          if (!staged || staged.size === 0) continue;
          const valid = new Set((p.controls || []).map((c) => c.key));
          const nextStaged = new Map(staged);
          for (const k of [...nextStaged.keys()]) {
            if (!valid.has(k)) {
              nextStaged.delete(k);
              changed = true;
            }
          }
          if (changed) copy.set(p.pageId, nextStaged);
        }
        return changed ? copy : prev;
      });
      setDetailsByPage((prev) => {
        let changed = false;
        const copy = new Map(prev);
        for (const p of next.pages || []) {
          const details = copy.get(p.pageId);
          if (!details || details.size === 0) continue;
          const valid = new Set((p.controls || []).map((c) => c.key));
          const nextDetails = new Map(details);
          for (const k of [...nextDetails.keys()]) {
            if (!valid.has(k)) {
              nextDetails.delete(k);
              changed = true;
            }
          }
          if (changed) copy.set(p.pageId, nextDetails);
        }
        return changed ? copy : prev;
      });
    } catch {}
  }, []);

  useEffect(() => {
    refresh();
    const es = new EventSource("/events");
    es.onmessage = () => refresh();
    return () => es.close();
  }, [refresh]);

  const page = useMemo(
    () => (data.pages || []).find((p) => p.pageId === selectedId) ?? null,
    [data.pages, selectedId],
  );

  const liveAnalysis = page && analysisByPage.get(page.pageId);
  const pageAnalysis = liveAnalysis?.source === page?.source ? liveAnalysis?.analysis : null;

  const handleParseResult = useCallback(
    (parseResult) => {
      if (!page || !parseResult?.root) return;
      const analysis = indexControls(parseResult.root, page.source);
      setAnalysisByPage((prev) => {
        const cur = prev.get(page.pageId);
        if (cur && cur.source === page.source) return prev;
        const next = new Map(prev);
        next.set(page.pageId, { source: page.source, analysis });
        return next;
      });
    },
    [page],
  );

  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => {
      composerRef.current?.focus();
    });
  }, []);

  const targetComposer = useCallback(
    (pageId, ctrlKey, { focus = true } = {}) => {
      setComposerTargetByPage((prev) => {
        const next = new Map(prev);
        if (ctrlKey) next.set(pageId, ctrlKey);
        else next.delete(pageId);
        return next;
      });
      if (focus) focusComposer();
    },
    [focusComposer],
  );

  const onRadioPick = useCallback(
    (ctrlKey, value) => {
      if (!page || !pageAnalysis) return;
      const control = pageAnalysis.controls.find((c) => c.key === ctrlKey);
      if (!control) return;
      const meta = pageAnalysis.choiceMeta?.get(ctrlKey);
      const optionLabel = meta?.options?.get(String(value)) ?? String(value);
      setStagedByPage((prev) => {
        const next = new Map(prev);
        const m = new Map(next.get(page.pageId) || []);
        m.set(ctrlKey, {
          control,
          label: control.question || optionLabel,
          pick: control.question ? optionLabel : "",
          choiceValue: String(value),
          message: `${meta?.name || meta?.question || "answer"}: ${value}`,
        });
        next.set(page.pageId, m);
        return next;
      });
      targetComposer(page.pageId, ctrlKey, { focus: true });
    },
    [page, pageAnalysis, targetComposer],
  );

  const onButtonToggle = useCallback(
    (ctrlKey, label, message) => {
      if (!page || !pageAnalysis) return;
      const control = pageAnalysis.controls.find((c) => c.key === ctrlKey);
      if (!control) return;
      const stagedNow = stagedByPage.get(page.pageId)?.get(ctrlKey)?.message !== message;
      setStagedByPage((prev) => {
        const next = new Map(prev);
        const m = new Map(next.get(page.pageId) || []);
        if (stagedNow) {
          const question = control.question || "";
          m.set(ctrlKey, { control, label: question || label, pick: question ? label : "", message });
        } else {
          m.delete(ctrlKey);
        }
        next.set(page.pageId, m);
        return next;
      });
      targetComposer(page.pageId, stagedNow ? ctrlKey : null, { focus: stagedNow });
    },
    [page, pageAnalysis, stagedByPage, targetComposer],
  );

  const stageForm = useCallback(
    (pageId, formKey, touchedMap, act, { focus = false } = {}) => {
      if (!pageAnalysis) return;
      const control = pageAnalysis.controls.find((c) => c.key === formKey);
      if (!control) return;
      const meta = pageAnalysis.formMeta?.get(formKey);
      setStagedByPage((prev) => {
        const next = new Map(prev);
        const m = new Map(next.get(pageId) || []);
        const prevItem = m.get(formKey);
        const btnLabel = act?.label ?? prevItem?.buttonLabel;
        const btnMsg = act?.message ?? prevItem?.buttonMessage;
        const { label, message } = buildFormPayload(meta, touchedMap, btnLabel, btnMsg);
        m.set(formKey, {
          control,
          label,
          pick: "",
          message,
          buttonLabel: btnLabel ?? null,
          buttonMessage: btnMsg ?? null,
        });
        next.set(pageId, m);
        return next;
      });
      targetComposer(pageId, formKey, { focus });
    },
    [pageAnalysis, targetComposer],
  );

  const onFormSubmit = useCallback(
    (formKey, act) => {
      if (!page) return;
      const touchedMap = extractFormValuesFromSnapshot(snapshotsRef.current.get(page.pageId)?.[formKey]);
      stageForm(page.pageId, formKey, touchedMap, act, { focus: true });
    },
    [page, stageForm],
  );

  const onOpenUrl = useCallback(
    (rawUrl) => {
      const dashTarget = parseDashboardLink(rawUrl);
      if (dashTarget) {
        if ((data.pages || []).some((p) => p.pageId === dashTarget)) {
          setSelectedId(dashTarget);
        }
        return;
      }
      if (/^https?:\/\//i.test(String(rawUrl ?? ""))) {
        window.open(rawUrl, "_blank", "noopener");
      }
    },
    [data.pages],
  );

  // Handle form field edits via Renderer's onStateUpdate
  const handleStateUpdate = useCallback(
    (snapshot) => {
      if (!page || !pageAnalysis || !snapshot || typeof snapshot !== "object") return;
      if (!prevFormSnapshotsRef.current.has(page.pageId)) {
        prevFormSnapshotsRef.current.set(page.pageId, new Map());
      }
      snapshotsRef.current.set(page.pageId, snapshot);
      const prevMap = prevFormSnapshotsRef.current.get(page.pageId);
      for (const [key, val] of Object.entries(snapshot)) {
        if (!pageAnalysis.formMeta.has(key)) continue;
        const fieldsMap = extractFormValuesFromSnapshot(val);
        const serialized = stableJson(val);
        if (prevMap.get(key) === serialized) continue;
        prevMap.set(key, serialized);
        // Keep focus in the input being edited (focus: false), matching herdr
        stageForm(page.pageId, key, fieldsMap, null, { focus: false });
      }
    },
    [page, pageAnalysis, stageForm],
  );

  // Handle non-Button actions (ListItem, card blocks, EditableTable) via Renderer's onAction
  const handleAction = useCallback(
    (event) => {
      if (!page || !event) return;
      if (event.type === "open_url") {
        onOpenUrl(event.params?.url);
        return;
      }
      if (event.type === "continue_conversation") {
        const msg = String(event.humanFriendlyMessage ?? "").trim();
        if (!msg) return;
        const table = pageAnalysis?.nodesByControl.get(event.formName);
        if (table?.typeName === "EditableTable") {
          const rows = event.formState[event.formName]?.[event.formName]?.value;
          if (!Array.isArray(rows)) return;
          const name = table.props.name || "Table";
          const columns = table.props.columns ?? [];
          const lines = rows.map((row, i) => {
            const cells = columns.map((column, j) =>
              `${column.header || column.key || `col${j + 1}`}=${row.values[j] ?? ""}`,
            );
            return `- ${row.id ?? `row-${i + 1}`}: ${cells.join(", ")}`;
          });
          onButtonToggle(event.formName, `Save ${name}`, [`Update ${name}`, ...lines].join("\n"));
          return;
        }
        // React card blocks append selected-item context after a newline.
        const key = event.params?.context?.split?.("\n", 1)[0];
        const node = pageAnalysis?.nodesByControl.get(key);
        if (!node) return;
        const label = node.typeName === "ListItem" ? node.props.actionLabel || node.props.title : msg;
        const act = extractButtonAction({ props: { label, action: node.props.action } });
        if (act.kind === "to_assistant") onButtonToggle(key, label, act.message);
      }
    },
    [page, pageAnalysis, onOpenUrl, onButtonToggle],
  );

  // Tool provider for live Query() statements via server POST /api/query
  const toolProvider = useMemo(() => {
    if (!page) return null;
    const pid = page.pageId;
    return {
      async callTool({ name, arguments: args }) {
        const call = page.queries?.find((q) =>
          q.toolName === name && JSON.stringify(q.args) === JSON.stringify(args ?? {}),
        );
        if (!call) throw new Error("Standalone queries require a literal tool name and arguments");
        const res = await fetch("/api/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pageId: pid, statementId: call.statementId }),
        });
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body?.error || `Query ${name} failed (${res.status})`);
        }
        return {
          content: [{ type: "text", text: JSON.stringify(body.result) }],
        };
      },
    };
  }, [page]);

  // Derived staged entries in page order
  const stagedMap = useMemo(
    () => (page ? stagedByPage.get(page.pageId) ?? new Map() : new Map()),
    [page, stagedByPage],
  );
  const detailsMap = useMemo(
    () => (page ? detailsByPage.get(page.pageId) ?? new Map() : new Map()),
    [page, detailsByPage],
  );
  const noteText = page ? noteByPage.get(page.pageId) ?? "" : "";

  const stagedEntries = useMemo(() => {
    if (!page || stagedMap.size === 0) return [];
    const order = new Map((pageAnalysis?.controls || []).map((c, i) => [c.key, i]));
    return [...stagedMap.entries()].sort(
      ([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity),
    );
  }, [page, stagedMap, pageAnalysis]);

  const rawTarget = page ? composerTargetByPage.get(page.pageId) ?? null : null;
  const activeTarget = rawTarget && stagedMap.has(rawTarget) ? rawTarget : null;
  const dockOpen = page ? Boolean(dockOpenByPage.get(page.pageId)) : false;

  // Scroll the open dock to the selected row whenever it opens or target changes
  useEffect(() => {
    if (dockOpen && selectedRowRef.current) {
      selectedRowRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [dockOpen, activeTarget, stagedEntries.length]);

  const composerValue = activeTarget ? detailsMap.get(activeTarget) ?? "" : noteText;
  const targetEntry = activeTarget ? stagedEntries.find(([k]) => k === activeTarget) : null;
  const targetLabel = targetEntry ? String(targetEntry[1].label || "").split("\n")[0].trim() : "";
  const composerPlaceholder = activeTarget
    ? targetLabel
      ? `Details for “${targetLabel}”…`
      : "Details for this answer…"
    : "Add context, follow-up questions, or a note for this agent…";

  // Auto-grow composer textarea between 2 and 6 rows
  useEffect(() => {
    const ta = composerRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const lineH = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    const minH = lineH * 2 + 8;
    const maxH = lineH * 6 + 8;
    ta.style.height = `${Math.max(minH, Math.min(maxH, ta.scrollHeight))}px`;
  }, [composerValue, selectedId, activeTarget]);

  const handleComposerChange = (e) => {
    if (!page) return;
    const val = e.target.value;
    if (activeTarget) {
      setDetailsByPage((prev) => {
        const next = new Map(prev);
        const m = new Map(next.get(page.pageId) || []);
        if (val) m.set(activeTarget, val);
        else m.delete(activeTarget);
        next.set(page.pageId, m);
        return next;
      });
    } else {
      setNoteByPage((prev) => {
        const next = new Map(prev);
        next.set(page.pageId, val);
        return next;
      });
    }
  };

  const handleUnstage = (ctrlKey) => {
    if (!page) return;
    setStagedByPage((prev) => {
      const next = new Map(prev);
      const m = new Map(next.get(page.pageId) || []);
      m.delete(ctrlKey);
      next.set(page.pageId, m);
      return next;
    });
    if (activeTarget === ctrlKey) {
      targetComposer(page.pageId, null, { focus: false });
    }
  };

  const handleClear = () => {
    if (!page) return;
    setStagedByPage((prev) => {
      const next = new Map(prev);
      next.delete(page.pageId);
      return next;
    });
    setDetailsByPage((prev) => {
      const next = new Map(prev);
      next.delete(page.pageId);
      return next;
    });
    setNoteByPage((prev) => {
      const next = new Map(prev);
      next.delete(page.pageId);
      return next;
    });
    setComposerTargetByPage((prev) => {
      const next = new Map(prev);
      next.delete(page.pageId);
      return next;
    });
    setDockOpenByPage((prev) => {
      const next = new Map(prev);
      next.delete(page.pageId);
      return next;
    });
  };

  const handleCopy = async () => {
    if (!page) return;
    const pageDir = data.pagesDir ? `${data.pagesDir}/${page.pageId}` : "";
    const items = stagedEntries.map(([k, it]) => ({
      ...it,
      details: detailsMap.get(k) || "",
    }));
    const text = formatAnswers(items, noteText, pageDir);
    if (!text) return;
    await copyText(text);
    setCopiedAnswers(true);
    clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopiedAnswers(false), 1800);
  };

  const pageContextValue = useMemo(
    () =>
      page
        ? {
            pageId: page.pageId,
            analysis: pageAnalysis,
            staged: stagedMap,
            onRadioPick,
            onButtonToggle,
            onFormSubmit,
            onOpenUrl,
          }
        : null,
    [page, pageAnalysis, stagedMap, onRadioPick, onButtonToggle, onFormSubmit, onOpenUrl],
  );

  const totalWaiting = (data.pages || []).reduce((s, p) => s + (p.waitingCount || 0), 0);
  const totalQuestions = page?.controls?.length ?? 0;
  const stagedCount = stagedEntries.length;
  const hasContent = stagedCount > 0 || noteText.trim().length > 0;
  const copyLabel = copiedAnswers
    ? "Copied!"
    : stagedCount > 0 && noteText.trim()
      ? `Copy ${stagedCount} + note`
      : stagedCount > 0
        ? `Copy ${stagedCount} ${stagedCount === 1 ? "answer" : "answers"}`
        : "Copy";

  const parentId = page ? parentPageId(page.pageId) : null;
  const hasParentPage = Boolean(parentId && (data.pages || []).some((p) => p.pageId === parentId));
  // Hydrate only on mount; snapshots are updated by the renderer during edits.
  const initialState = useMemo(() => snapshotsRef.current.get(selectedId), [selectedId]);

  return (
    <ThemeProvider mode={systemMode}>
      <div className="od-app">
        <aside className="od-sidebar">
          <div className="od-side-hdr">
            <span>openui-dashboard</span>
            <span className="od-badge">{totalWaiting} waiting</span>
          </div>
          <div className="od-side-list">
            {(data.pages || []).map((p) => (
              <button
                key={p.pageId}
                type="button"
                className={`od-side-row${p.pageId === selectedId ? " active" : ""}`}
                onClick={() => setSelectedId(p.pageId)}
              >
                <div className="od-row-top">
                  <span className="od-row-title">
                    {p.space_name} · {p.agent}
                  </span>
                  {p.waitingCount > 0 && <span className="od-badge">{p.waitingCount}</span>}
                </div>
                <div className="od-row-meta">
                  {p.pageId} · updated {ageStr(p.updated_at)}
                </div>
              </button>
            ))}
          </div>
        </aside>

        <main className="od-main">
          {!page ? (
            <>
              <header className="od-page-hdr">
                <span>Watching {data.pagesDir || "~/.openui-dashboard/pages"}</span>
              </header>
              <div className="od-page-scroll">
                <div className="od-empty">
                  <div className="od-empty-title">No agent pages yet</div>
                  <div>
                    Point any coding agent at the manual and have it write OpenUI Lang patches under{" "}
                    <code>{data.pagesDir}/&lt;session&gt;/patches/</code>.
                  </div>
                  <pre className="od-empty-pre">
                    {`Read ${data.manualPath} and keep a live OpenUI dashboard under ${data.pagesDir}/<session>/patches/ with current state, pending decisions, and recommendations.`}
                  </pre>
                  <button
                    type="button"
                    className="od-btn od-btn-primary"
                    onClick={async () => {
                      const prompt = `Read ${data.manualPath} and keep a live OpenUI dashboard under ${data.pagesDir}/<session>/patches/ with current state, pending decisions, and recommendations.`;
                      await copyText(prompt);
                      setCopiedPrompt(true);
                      setTimeout(() => setCopiedPrompt(false), 1500);
                    }}
                  >
                    {copiedPrompt ? "Copied!" : "Copy prompt for agent"}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <header className="od-page-hdr">
                <div className="od-page-hdr-left">
                  {hasParentPage && (
                    <button
                      type="button"
                      className="od-btn od-btn-ghost od-back-btn"
                      onClick={() => setSelectedId(parentId)}
                    >
                      ← Back
                    </button>
                  )}
                  <span className="od-page-hdr-title">
                    {page.space_name} · {page.agent}
                  </span>
                  <span className="od-page-hdr-tid">{page.pageId}</span>
                </div>
                <span className="od-page-hdr-right">updated {ageStr(page.updated_at)}</span>
              </header>

              <div className="od-page-scroll">
                <div className="od-page-inner">
                  {page.errorText && <div className="od-err-box">{page.errorText}</div>}
                  {page.source && (
                    <DashboardPageContext.Provider value={pageContextValue}>
                      <Renderer
                        key={page.pageId}
                        response={page.source}
                        library={dashboardLibrary}
                        isStreaming={false}
                        onAction={handleAction}
                        onStateUpdate={handleStateUpdate}
                        initialState={initialState}
                        onParseResult={handleParseResult}
                        toolProvider={toolProvider}
                      />
                    </DashboardPageContext.Provider>
                  )}
                </div>
              </div>

              <div className="od-composer-dock">
                {stagedCount > 0 && (
                  <div className="od-answers-dock">
                    <button
                      type="button"
                      className="od-dock-head"
                      aria-expanded={dockOpen}
                      onClick={() =>
                        setDockOpenByPage((prev) => {
                          const next = new Map(prev);
                          next.set(page.pageId, !dockOpen);
                          return next;
                        })
                      }
                    >
                      <span className="od-dock-chevron" aria-hidden="true">
                        {dockOpen ? "▾" : "▸"}
                      </span>
                      <span className="od-dock-dot" aria-hidden="true" />
                      <span className="od-dock-count">
                        {totalQuestions > 0
                          ? `${stagedCount} of ${totalQuestions} answered`
                          : `${stagedCount} answered`}
                      </span>
                      <span className="od-dock-target">
                        {activeTarget ? `Details for ${targetLabel || "answer"}` : "Writing a note"}
                      </span>
                    </button>

                    {dockOpen && (
                      <div
                        className="od-dock-list"
                        style={{
                          maxHeight: `${Math.min(stagedEntries.length + 1, DOCK_ROWS) * DOCK_ROW_H + DOCK_LIST_EXTRA}px`,
                        }}
                      >
                        {stagedEntries.map(([ctrlKey, item]) => {
                          const isActive = activeTarget === ctrlKey;
                          const hasDetails = Boolean(String(detailsMap.get(ctrlKey) ?? "").trim());
                          const rowTitle = String(item.label || "").split("\n")[0];
                          const rowValue = item.pick ?? "";
                          return (
                            <div
                              key={ctrlKey}
                              ref={isActive ? selectedRowRef : null}
                              role="button"
                              tabIndex={0}
                              className={`od-dock-row${isActive ? " active" : ""}`}
                              onClick={() => targetComposer(page.pageId, ctrlKey, { focus: true })}
                              onKeyDown={(e) => {
                                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                                  e.preventDefault();
                                  targetComposer(page.pageId, ctrlKey, { focus: true });
                                }
                              }}
                            >
                              <span className="od-dock-row-title">{rowTitle}</span>
                              <span className="od-dock-row-val">{rowValue}</span>
                              {hasDetails && <span className="od-dock-row-dot" aria-label="Has details" />}
                              <button
                                type="button"
                                className="od-dock-row-x"
                                title="Remove answer"
                                aria-label={`Remove ${rowTitle}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleUnstage(ctrlKey);
                                }}
                              >
                                ×
                              </button>
                            </div>
                          );
                        })}
                        <div
                          ref={activeTarget == null ? selectedRowRef : null}
                          role="button"
                          tabIndex={0}
                          className={`od-dock-row${activeTarget == null ? " active" : ""}`}
                          onClick={() => targetComposer(page.pageId, null, { focus: true })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              targetComposer(page.pageId, null, { focus: true });
                            }
                          }}
                        >
                          <span className="od-dock-row-title">Note</span>
                          <span className="od-dock-row-val">
                            General context or follow-up questions
                          </span>
                          {noteText.trim().length > 0 && (
                            <span className="od-dock-row-dot" aria-label="Has note" />
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="od-composer-card">
                  <textarea
                    ref={composerRef}
                    className="od-composer-ta"
                    rows={2}
                    placeholder={composerPlaceholder}
                    value={composerValue}
                    onChange={handleComposerChange}
                  />
                  <div className="od-composer-foot">
                    <span className="od-composer-hint">
                      Enter adds a new line · Copy pastes with [openui-dashboard]
                    </span>
                    <div className="od-composer-actions">
                      {hasContent && (
                        <button type="button" className="od-btn od-btn-ghost" onClick={handleClear}>
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        className="od-btn od-btn-accent"
                        disabled={!hasContent}
                        onClick={handleCopy}
                      >
                        {copyLabel}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </ThemeProvider>
  );
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<DashboardApp />);
}
