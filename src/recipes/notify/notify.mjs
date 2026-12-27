import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

function readPayload() {
  try {
    const raw = readFileSync(0, "utf8").trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function escapeAppleScript(text) {
  return String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function escapePowerShell(text) {
  return String(text).replace(/'/g, "''");
}

function messages(payload) {
  const event = String(payload.event ?? payload.hook_event_name ?? "");
  const isNotification = event === "notification" || event === "Notification" || event === "permission.asked";
  if (isNotification) {
    return { title: "add-hook", body: "Agent needs your input" };
  }
  return { title: "add-hook", body: "Agent finished" };
}

function notifyLinux(title, body) {
  const result = spawnSync("notify-send", ["-a", "add-hook", title, body], { stdio: "ignore" });
  if (result.error && result.error.code === "ENOENT") return;
}

function notifyMac(title, body) {
  const script = `display notification "${escapeAppleScript(body)}" with title "${escapeAppleScript(title)}"`;
  const result = spawnSync("osascript", ["-e", script], { stdio: "ignore" });
  if (result.error && result.error.code === "ENOENT") return;
}

function notifyWindows(title, body) {
  const t = escapePowerShell(title);
  const b = escapePowerShell(body);
  const script = [
    "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null",
    "[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null",
    `$xml = New-Object Windows.Data.Xml.Dom.XmlDocument`,
    `$xml.LoadXml('<toast><visual><binding template="ToastText02"><text id="1">${t}</text><text id="2">${b}</text></binding></visual></toast>')`,
    "$toast = New-Object Windows.UI.Notifications.ToastNotification $xml",
    `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('add-hook').Show($toast)`,
  ].join("; ");
  const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { stdio: "ignore" });
  if (result.error && result.error.code === "ENOENT") return;
}

const payload = readPayload();
const { title, body } = messages(payload);
try {
  if (process.platform === "linux") notifyLinux(title, body);
  else if (process.platform === "darwin") notifyMac(title, body);
  else if (process.platform === "win32") notifyWindows(title, body);
} catch {
  // notifications are best effort: never fail the agent turn
}
process.exit(0);
