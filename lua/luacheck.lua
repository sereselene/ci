return {
    std = "lua54",
    codes = true,
    max_line_length = 200,
    max_cyclomatic_complexity = 10,
    ignore = {
        "212/self",
        "212/_.*",
    },
    read_globals = {
        "ui",
        "id",
        "Event",
        "Plugin",
        "PersistentDB",
        "config",
        "Player",
        "SkillType",
        "prettyui",
    },
    globals = {
        "PluginShutdown",
    },
    not_globals = {
        "os",
    },
    exclude_files = {
        "node_modules",
    },
}
