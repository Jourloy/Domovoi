import {t} from "./language";

/*
 * What projects are made with. The API checks the same names (`backend/src/projects.rs` of the project) and returns
 * languages in this order: a new one is added in both places.
 */

/** Only a game has an engine. */
export const engineNames = {
	godot: "Godot",
	unity: "Unity",
	unreal: "Unreal Engine",
	get roblox() { return t("Roblox Studio"); },
	get gamemaker() { return t("GameMaker"); },
	get construct() { return t("Construct"); },
	get defold() { return t("Defold"); },
	get cocos() { return t("Cocos Creator"); },
	get bevy() { return t("Bevy"); },
	get phaser() { return t("Phaser"); },
	three_js: "three.js",
	get renpy() { return t("Ren’Py"); },
	get rpg_maker() { return t("RPG Maker"); },
	get custom() { return t("Custom engine"); },
};
export type GameEngine = keyof typeof engineNames;

/** Only an app or a site has a framework. */
export const frameworkNames = {
	next_js: "Next.js",
	react: "React",
	vue: "Vue",
	get nuxt() { return t("Nuxt"); },
	svelte: "Svelte",
	get angular() { return t("Angular"); },
	get astro() { return t("Astro"); },
	flutter: "Flutter",
	get react_native() { return t("React Native"); },
	electron: "Electron",
	get tauri() { return t("Tauri"); },
	get swiftui() { return t("SwiftUI"); },
	get jetpack_compose() { return t("Jetpack Compose"); },
	get django() { return t("Django"); },
	get laravel() { return t("Laravel"); },
	get rails() { return t("Ruby on Rails"); },
	get wordpress() { return t("WordPress"); },
};
export type Framework = keyof typeof frameworkNames;

export const languageNames = {
	typescript: "TypeScript",
	javascript: "JavaScript",
	python: "Python",
	rust: "Rust",
	go: "Go",
	c_sharp: "C#",
	cpp: "C++",
	c: "C",
	get java() { return t("Java"); },
	kotlin: "Kotlin",
	swift: "Swift",
	get dart() { return t("Dart"); },
	get gdscript() { return t("GDScript"); },
	get luau() { return t("Luau"); },
	get lua() { return t("Lua"); },
	php: "PHP",
	get ruby() { return t("Ruby"); },
	get elixir() { return t("Elixir"); },
};
export type Language = keyof typeof languageNames;
