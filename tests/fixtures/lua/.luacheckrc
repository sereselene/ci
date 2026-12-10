local config = require("lua/luacheck")

table.insert(config.read_globals, "fixture")

return config
