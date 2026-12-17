import { describe, expect, it } from "vitest";
import { rank, shortPath } from "./folders";

describe("rank", () => {
  // Paseo's fuzzy search matches any path with the letters in order, so a search for
  // "photo-editor" put unrelated folders ahead of the project's own.
  const found = [
    "C:\\Users\\alex\\go\\pkg\\mod\\example.com\\pathtool@v1.0.0",
    "C:\\Users\\alex\\Videos\\photos_to_edit_later",
    "D:\\Projects\\Photo Editor Pro\\assets",
    "D:\\Projects\\PhotoEditor",
    "D:\\Projects\\Photo Editor Pro",
  ];

  it("shows folders named like the search, exact first, and drops loose matches", () => {
    expect(rank(found, "photo-editor")).toEqual([
      "D:\\Projects\\PhotoEditor",
      "D:\\Projects\\Photo Editor Pro",
      "D:\\Projects\\Photo Editor Pro\\assets",
    ]);
  });

  // Cargo's build folders repeat the crate name and sat right under the project.
  it("puts build output after the project it was built from", () => {
    const folders = [
      "D:\\cargo-target\\debug\\build\\notes-app-1a2b3c4d5e6f7a8b",
      "C:\\Users\\alex\\code\\notes-app\\assets",
      "C:\\Users\\alex\\code\\notes-app",
    ];
    expect(rank(folders, "notes-app")).toEqual([folders[2], folders[1], folders[0]]);
  });

  it("ranks an exact full-path match ahead of similar folders and same-squashed names", () => {
    const folders = [
      "D:\\qa\\demo-old",
      "D:\\other\\dqademo",
      "D:\\qa\\demo",
      "D:\\qa\\demo\\nested",
    ];
    expect(rank(folders, "D:/qa/demo")).toEqual([
      "D:\\qa\\demo",
      "D:\\other\\dqademo",
      "D:\\qa\\demo-old",
      "D:\\qa\\demo\\nested",
    ]);
  });

  it("treats POSIX full-path exact matches case-sensitively while keeping Windows and UNC case-insensitive", () => {
    const posixFolders = ["/srv/qa/Demo", "/srv/qa/demo"];
    expect(rank(posixFolders, "/srv/qa/demo")).toEqual(["/srv/qa/demo", "/srv/qa/Demo"]);
    expect(rank(posixFolders, "/srv/qa/Demo")).toEqual(["/srv/qa/Demo", "/srv/qa/demo"]);

    const windowsFolders = ["D:\\qa\\demo-old", "D:\\qa\\Demo"];
    expect(rank(windowsFolders, "d:/qa/demo")).toEqual(["D:\\qa\\Demo", "D:\\qa\\demo-old"]);

    const uncFolders = ["\\\\srv\\Share\\Demo-old", "\\\\srv\\Share\\Demo"];
    expect(rank(uncFolders, "//srv/share/demo")).toEqual([
      "\\\\srv\\Share\\Demo",
      "\\\\srv\\Share\\Demo-old",
    ]);

    expect(shortPath("/home/alice/demo", "/home/alice")).toBe("~/demo");
    expect(shortPath("/home/Alice/demo", "/home/alice")).toBe("/home/Alice/demo");
    expect(shortPath("C:\\Users\\Alice\\demo", "C:\\Users\\alice")).toBe("~\\demo");
  });
});
