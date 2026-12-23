/*
 * What projects are made with. The API checks the same names (`backend/src/projects.rs` of the project) and returns
 * languages in this order: a new one is added in both places.
 */

/** Only a game has an engine. */
export const engineNames = {
	godot: "Godot",
	unity: "Unity",
	unreal: "Unreal Engine",
	roblox: "Roblox Studio",
	gamemaker: "GameMaker",
	construct: "Construct",
	defold: "Defold",
	cocos: "Cocos Creator",
	bevy: "Bevy",
	phaser: "Phaser",
	three_js: "three.js",
	renpy: "Ren’Py",
	rpg_maker: "RPG Maker",
	custom: "Custom engine",
};
export type GameEngine = keyof typeof engineNames;

/** Only an app or a site has a framework. */
export const frameworkNames = {
	next_js: "Next.js",
	react: "React",
	vue: "Vue",
	nuxt: "Nuxt",
	svelte: "Svelte",
	angular: "Angular",
	astro: "Astro",
	flutter: "Flutter",
	react_native: "React Native",
	electron: "Electron",
	tauri: "Tauri",
	swiftui: "SwiftUI",
	jetpack_compose: "Jetpack Compose",
	django: "Django",
	laravel: "Laravel",
	rails: "Ruby on Rails",
	wordpress: "WordPress",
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
	java: "Java",
	kotlin: "Kotlin",
	swift: "Swift",
	dart: "Dart",
	gdscript: "GDScript",
	luau: "Luau",
	lua: "Lua",
	php: "PHP",
	ruby: "Ruby",
	elixir: "Elixir",
};
export type Language = keyof typeof languageNames;
