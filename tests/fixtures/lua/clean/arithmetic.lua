local step <const> = 1

local function add(first, second)
    return first + second + step
end

local function onEvent(_event, __)
    return step
end

return { add = add, onEvent = onEvent, shared = ui, extra = fixture }
