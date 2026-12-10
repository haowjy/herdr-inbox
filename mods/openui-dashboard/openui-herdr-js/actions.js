// Pure OpenUI button action extraction (no GPUI or Herdr dependency).
// Shared by openui-herdr-js renderers, mods/openui-dashboard/core.js, and the standalone web fallback.

export function extractButtonAction(node) {
  const label = String(node?.props?.label ?? node?.props?.name ?? "Click");
  let action = node?.props?.action;
  if (!action || typeof action !== "object") {
    return { kind: "to_assistant", label, message: label };
  }
  if (
    action.name === "Action" &&
    Array.isArray(action.args?.[0]?.els) &&
    action.args[0].els[0]
  ) {
    action = action.args[0].els[0];
  } else if (Array.isArray(action.steps) && action.steps[0] && typeof action.steps[0] === "object") {
    action = action.steps[0];
  }
  const name = action.name ?? action.type ?? "";
  if (name === "OpenUrl" || name === "open_url") {
    const url = String(
      action.url ??
        action.mappedProps?.url?.v ??
        action.params?.url ??
        action.args?.[0]?.v ??
        ""
    );
    return { kind: "open_url", label, url };
  }
  const message = String(
    action.message ??
      action.mappedProps?.message?.v ??
      action.params?.message ??
      action.args?.[0]?.v ??
      label
  );
  return { kind: "to_assistant", label, message };
}
