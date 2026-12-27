type Drawing = {at: readonly [x: number, y: number]; rows: readonly string[]};

const across: Drawing = {
	at: [7, 4],
	rows: [
		"    #     #",
		"   ##     ##",
		"  #.#     #.#",
		" #..#######..#",
		"#.............#",
		" #..#######..#",
		"  #.#     #.#",
		"   ##     ##",
		"    #     #",
	],
};

/** The shapes of the cursor in cells: `#` is the line, `.` the filling. `at` is the cell that points. */
export const shapes = {
	arrow: {
		at: [0, 0],
		rows: [
			"#",
			"##",
			"#.#",
			"#..#",
			"#...#",
			"#....#",
			"#.....#",
			"#......#",
			"#.......#",
			"#....#####",
			"#..##",
			"#.#",
			"##",
		],
	},
	hand: {
		at: [4, 0],
		rows: [
			"    ##",
			"   #..#",
			"   #..#",
			"   #..#",
			"   #..###",
			"   #..#..###",
			" ###..#..#..#",
			"#..#........#",
			"#...........#",
			" #..........#",
			"  #.........#",
			"  #........#",
			"   #.......#",
			"    #######",
		],
	},
	grab: {
		at: [6, 6],
		rows: [
			"     ####",
			"   ##..#.##",
			"  #.#..#.#.#",
			"  #.#..#.#.#",
			"  #.#..#.#.#",
			" ##........#",
			"#..#.......#",
			"#..........#",
			" #.........#",
			"  #.......#",
			"   #......#",
			"    ######",
		],
	},
	grabbing: {
		at: [6, 4],
		rows: [
			"   #######",
			"  #..#.#.##",
			"  #..#.#.#.#",
			" ##........#",
			"#..........#",
			"#..........#",
			" #........#",
			"  #.......#",
			"   #######",
		],
	},
	text: {
		at: [2, 6],
		rows: ["## ##", "  #", "  #", "  #", "  #", "  #", "  #", "  #", "  #", "  #", "  #", "  #", "## ##"],
	},
	resize: across,
	/** The same figure turned on its side. */
	"resize-y": {
		at: [across.at[1], across.at[0]],
		rows: Array.from({length: 15}, (_, x) => across.rows.map(row => row[x] ?? " ").join("")),
	},
} satisfies Record<string, Drawing>;

export type AtmosphereCursorShape = keyof typeof shapes;
