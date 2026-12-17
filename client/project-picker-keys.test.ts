import { expect, it } from "vitest";
import { filterProjects } from "./project-picker-search";
import { isImeComposing, pickerKeyAction } from "./project-picker-keys";

const key = (name: string, extra: { isComposing?: boolean; keyCode?: number } = {}) => ({
  nativeEvent: { key: name, ...extra },
});

it("leaves every key to the IME while composing, including Enter, arrows and Escape", () => {
  const composingEnter = key("Enter", { isComposing: true });
  expect(isImeComposing(composingEnter)).toBe(true);
  expect(pickerKeyAction(composingEnter)).toBe("ignore");
  expect(pickerKeyAction(key("Enter", { keyCode: 229 }))).toBe("ignore");
  expect(pickerKeyAction(key("ArrowDown", { isComposing: true }))).toBe("ignore");
  expect(pickerKeyAction(key("ArrowUp", { keyCode: 229 }))).toBe("ignore");
  expect(pickerKeyAction(key("Escape", { isComposing: true }))).toBe("ignore");
  expect(pickerKeyAction(key("Escape", { keyCode: 229 }))).toBe("ignore");
});

it("keeps normal keyboard navigation, connect and cancel after composition ends", () => {
  expect(pickerKeyAction(key("ArrowDown"))).toBe("next");
  expect(pickerKeyAction(key("ArrowUp"))).toBe("previous");
  expect(pickerKeyAction(key("Enter"))).toBe("connect");
  expect(pickerKeyAction(key("Escape"))).toBe("cancel");
  expect(pickerKeyAction(key("a"))).toBe("none");
  expect(isImeComposing(key("Enter"))).toBe(false);
});

it("only shows the Chinese projects matching the composed query once Enter is ignored", () => {
  const projects = [
    { label: "中文-测试一", directory: "/tmp/中文-测试一" },
    { label: "中文_测试二", directory: "/tmp/中文_测试二" },
  ];
  expect(filterProjects(projects, "中文 测试")).toEqual(projects);
  expect(filterProjects(projects, "中文 测试一")).toEqual([projects[0]]);
  expect(pickerKeyAction(key("Enter", { isComposing: true, keyCode: 229 }))).toBe("ignore");
  expect(pickerKeyAction(key("Enter"))).toBe("connect");
});
