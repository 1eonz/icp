-- ~/.config/mpv/scripts/ptz_osc_fixed.lua
-- mpv 0.33.1 完全兼容版本，通过OSC按钮事件触发

local ass = require("mp.assdraw")
local msg = require("mp.msg")
local utils = require("mp.utils")

local WIDTH_SCALE = 0
local HEIGHT_SCALE = 1
local g_panel_width = 300   -- ptz面板默认宽度
local g_panel_height = 270  -- ptz面板默认高度

-- PTZ 配置
local ptz = {    
    buttons = {},
    win_width = 0,          -- 视频窗口宽度
    win_height = 0,         -- 视频窗口高度
    panel_width = g_panel_width,      -- ptz面板宽度
    panel_height = g_panel_height,    -- ptz面板高度
    startX = 5,             -- ptz面板按键绘制 起始坐标 x
    startY = 40,            -- ptz面板按键绘制 起始坐标 y
    frameslice = 10,        -- ptz面板与播放窗口的边界宽度
    cid = 0,                -- 业务cid
    sessionid = 0,          -- jssdk与msp链接的会话id
    enabled = true,         -- ptz面板是否生效
    ptz_move_bufs = {1, 2, 3, 4, 11, 12, 13, 14},  -- ptz面板中，控制云台移动、旋转的按键编号
    ptz_move_timer = nil,   -- ptz控制面板云台转动延时定时器
    ptz_move_sec = 1.5,     -- ptz云台转动时长 1.5 sec
    
    -- 拉框放大、缩小的区域，顺序为：播放窗口长度像素值，播放窗口宽度像素值，拉框中心横坐标像素值，拉框中心的纵坐标像素值，拉框长度像素值，拉框宽度像素值;
    -- 以逗号分割,注意以上所有值必须为整数,不支持小数点。 Eg:"1280,720,1000,600,100,50"
    body = "",
    ip = "192.168.1.100",
    port = 80,
    speed = 5,
    preset_count = 3,
    visible = false,      -- 面板可见状态
    timer = nil,
    initialized = false,
    
    -- 共享内存配置（简化版）
    shm_enabled = true,
    signal_file = "/tmp/ptz_signal",     -- 按钮信息文件
    trigger_file = "/tmp/ptz_trigger",   -- 触发信号文件

    ptz_hide_delay = 1.0,                -- 鼠标停止移动后1.0秒隐藏
    mouse_idle_timer = nil,              -- 鼠标移动处理定时器

    -- 拉框放大、缩小功能定位区域
    pull_frame_pos_begin = {x = 0, y = 0},
    pull_frame_pos_end = {x = 0, y = 0},
    pull_frame_pos_start_flag = false;
    pull_frame_timer = nil,              -- 拉框矩形绘制定时器

    -- 双击检测参数
    double_click_time = 300,  -- 双击时间阈值（毫秒）
    last_click_time = 1.0,
    last_click_x = 0,
    last_click_y = 0,
    click_timer = nil,

    -- 左键按下释放检测   *** 暂未使用 ***
    mouse_pressed = false,
    press_timer = nil,
}

local function contains(arr, val)
    for i = 1, #arr do
        if arr[i] == val then
            return true
        end
    end
    return false
end

-- ========== 简化版共享内存通知函数 ==========
function notify_cpp(button_id)
end

-- ========== 初始化共享内存文件 ==========
function init_shm_files()
    if not ptz.shm_enabled then return end
    
    -- 清理旧文件
    os.execute('rm -f ' .. ptz.signal_file)
    os.execute('rm -f ' .. ptz.trigger_file)
    
    -- 创建新文件并设置权限
    os.execute('touch ' .. ptz.signal_file)
    os.execute('touch ' .. ptz.trigger_file)
    os.execute('chmod 666 ' .. ptz.signal_file)
    os.execute('chmod 666 ' .. ptz.trigger_file)
    
    -- 写入初始状态
    os.execute('echo "init" > ' .. ptz.signal_file)
    
    msg.info("共享内存文件初始化完成")
    msg.info("信号文件: " .. ptz.signal_file)
    msg.info("触发文件: " .. ptz.trigger_file)
end

-- 绘制虚线矩形函数
function draw_dashed_rect(assObj, x1, y1, x2, y2, color, dash_length, gap_length, line_width)
    -- msg.info("[绘制矩形] x1:y1 = " .. tostring(x1) .. " : " .. tostring(y1) .. ", x2:y2 = " .. tostring(x2) .. " : " .. tostring(y2))
    -- 默认参数
    dash_length = dash_length or 5
    gap_length = gap_length or 3
    line_width = line_width or 2
    
    
    -- 绘制上边（水平虚线）
    local x = x1
    while x < x2 do
        local x_end = math.min(x + dash_length, x2)
        assObj:new_event()
        assObj:pos(0, 0)
        -- 设置线条样式
        assObj:append(string.format("{\\bord%d\\shad0\\1c&H%s&\\3c&H%s&\\alpha&H00}", 
            line_width, color, color))
        assObj:draw_start()
        assObj:move_to(x, y1)
        assObj:line_to(x_end, y1)
        assObj:draw_stop()
        x = x_end + gap_length
    end
    
    -- 绘制下边（水平虚线）
    x = x1
    while x < x2 do
        local x_end = math.min(x + dash_length, x2)
        assObj:new_event()
        assObj:pos(0, 0)
        assObj:append(string.format("{\\bord%d\\shad0\\1c&H%s&\\3c&H%s&\\alpha&H00}", 
            line_width, color, color))
        assObj:draw_start()
        assObj:move_to(x, y2)
        assObj:line_to(x_end, y2)
        assObj:draw_stop()
        x = x_end + gap_length
    end
    
    -- 绘制左边（垂直虚线）
    local y = y1
    while y < y2 do
        local y_end = math.min(y + dash_length, y2)
        assObj:new_event()
        assObj:pos(0, 0)
        assObj:append(string.format("{\\bord%d\\shad0\\1c&H%s&\\3c&H%s&\\alpha&H00}", 
            line_width, color, color))
        assObj:draw_start()
        assObj:move_to(x1, y)
        assObj:line_to(x1, y_end)
        assObj:draw_stop()
        y = y_end + gap_length
    end
    
    -- 绘制右边（垂直虚线）
    y = y1
    while y < y2 do
        local y_end = math.min(y + dash_length, y2)
        assObj:new_event()
        assObj:pos(0, 0)
        assObj:append(string.format("{\\bord%d\\shad0\\1c&H%s&\\3c&H%s&\\alpha&H00}", 
            line_width, color, color))
        assObj:draw_start()
        assObj:move_to(x2, y)
        assObj:line_to(x2, y_end)
        assObj:draw_stop()
        y = y_end + gap_length
    end
end

-- 绘制一个矩形虚线框
function render_my_elements(as)   
    if not ptz.pull_frame_pos_start_flag then
        return
    end
    if (ptz.pull_frame_pos_begin.x == 0 and ptz.pull_frame_pos_begin.y == 0) or (ptz.pull_frame_pos_end.x == 0 and ptz.pull_frame_pos_end.y == 0) then
        return
    end
    -- 绘制拉框矩形区域
    if ptz.pull_frame_pos_begin.x <= ptz.pull_frame_pos_end.x then
        draw_dashed_rect(as, ptz.pull_frame_pos_begin.x, ptz.pull_frame_pos_begin.y, 
        ptz.pull_frame_pos_end.x, ptz.pull_frame_pos_end.y, "FF0000", 4, 8, 2)
    else
        draw_dashed_rect(as, ptz.pull_frame_pos_end.x, ptz.pull_frame_pos_end.y, 
        ptz.pull_frame_pos_begin.x, ptz.pull_frame_pos_begin.y, "FF0000", 4, 8, 2)
    end
    
    -- -- 方法2：使用样式表
    -- local style = {
    --     color = "00FF00",      -- 绿色
    --     dash_length = 10,       -- 虚线长度
    --     gap_length = 5,         -- 间隙长度
    --     line_width = 3,         -- 线宽
    --     alpha = 0,              -- 不透明
    --     corner_radius = 20      -- 圆角半径
    -- }
    -- draw_dashed_rect(as, 500, 100, 800, 300, style)
    
--    mp.set_osd_ass(w, h, as.text)
end

-- 检查鼠标是否在PTZ面板上
function check_mouse_on_ptz()
    -- 这里需要根据你的PTZ面板实际位置来修改
    local ax, ay = mp.get_mouse_pos()
    local screen_w, screen_h = mp.get_osd_size()
    
    -- PTZ面板左上角对应的位置
    local panel_x = screen_w - ptz.panel_width - ptz.frameslice
    local panel_y = ptz.panel_height + ptz.frameslice
    local iRet = false
    if (ax >= panel_x and ax <= screen_w - ptz.frameslice and ay >= ptz.frameslice and ay <= panel_y) then
        iRet = true
    end
    msg.info("check_mouse_on_ptz result: " .. tostring(iRet))
    return iRet
end

-- 鼠标移动事件处理
function handle_mouse_move()
    local x, y = mp.get_mouse_pos()
    local w, h = mp.get_osd_size()
    msg.info("获得鼠标移动事件，当前窗口大小：W = " .. w .. ", H = " .. h ..", 鼠标点击在播放器上的位置: X = " .. x .. ", Y = " .. y)
    -- 重置空闲计时器
    if ptz.mouse_idle_timer then
        ptz.mouse_idle_timer:kill()
        ptz.mouse_idle_timer = nil
    end
    
    -- 鼠标移动显示PTZ面板
    ptz.visible = true;
    show_ptz_panel()
        
    -- 创建新的计时器，每个1.5秒检测一下鼠标位置，如果鼠标不在PTZ面板上，就隐藏
    ptz.mouse_idle_timer = mp.add_timeout(ptz.ptz_hide_delay, function()
        if not check_mouse_on_ptz() then
            ptz.visible = false;
            hide_ptz_panel()
        end
    end)
end

-- 定义一个函数来旋转视频
function rotate_video()
    -- 获取当前旋转角度
    local current_rotate = mp.get_property_number("video-rotate")
    -- 设置新的旋转角度（当前角度 + 90度）
    current_rotate = current_rotate + 90
    if current_rotate >= 360 then
        current_rotate = 0
    end
    mp.set_property_number("video-rotate", current_rotate)
end

function stop_ptz_move()
    msg.info("stop ptz_move_timer, current time: " .. os.time())
    if ptz.ptz_move_timer then
        ptz.ptz_move_timer:kill()
        ptz.ptz_move_timer = nil
        mp.msg.info("ptz_move_timer 已停止")
    end

    -- 使用 script-message 发送到所有客户端
    mp.commandv("script-message", "ptz-event", 
        "type=ptz_button_click", 
        "ptz_button_name=" .. "停止", 
        "act=" .. 15, 
        "value=" .. ptz.speed, 
        "cid=" .. ptz.cid,
        "body=" .. ptz.body,
        "sessionid=" .. ptz.sessionid,
        "timestamp=" .. os.time())
end

-- ========== 鼠标单击处理函数 ==========
function handle_mouse_single_click(mouse_event)
    msg.info("获得鼠标事件，事件类别: " .. mouse_event)
    local x = ptz.last_click_x
    local y = ptz.last_click_y
    local w, h = mp.get_osd_size()
    
    -- 鼠标所在面板的位置获取
    local panel_x = w - ptz.panel_width - ptz.frameslice
    local panel_y = 0 
    local pos_x = x - panel_x - ptz.startX
    local pos_y = y - panel_y - ptz.startY

    msg.info("当前窗口大小：W = " .. w .. ", H = " .. h ..", 鼠标点击在播放器上的位置: X = " .. x .. ", Y = " .. y .. 
    ", 鼠标点击ptz界面的位置: X = " .. pos_x .. ", Y = " .. pos_y .. ", 关闭按键信息: x:y:w:d = " .. (ptz.panel_width + ptz.frameslice - ptz.startX - ptz.close_btn_size) .. ":" .. 
    (0 - ptz.startY) .. ":" .. (ptz.panel_width + ptz.frameslice - ptz.startX) .. ":" .. (0 - ptz.startY + ptz.close_btn_size) .. ", panel_x: " .. panel_x .. ", panel_y: " .. panel_y .. ", panel_width: " .. ptz.panel_width .. ", frameslice: " .. ptz.frameslice)
    for act, btn in ipairs(ptz.buttons) do
        if btn.posX_Min <= pos_x and pos_x <= btn.posX_Max and btn.posY_Min <= pos_y and pos_y <= btn.posY_Max then             
            msg.info("捕获到按键被点击，按键名称：" .. btn.tooltip .. ", current time: " .. os.time()) 
            
            if contains(ptz.ptz_move_bufs, act) then
                msg.info("act(" .. act .. ") create ptz_move_timer，current time: " .. os.time())
                if not ptz.ptz_move_timer then
                    ptz.ptz_move_timer = mp.add_timeout(ptz.ptz_move_sec, function()
                        stop_ptz_move()
                        ptz.ptz_move_timer = nil  -- 定时器执行后清空
                    end)
                end
            end

            if act == 19 or act == 20 then
                if ptz.buttons[19].press or ptz.buttons[20].press then
                    ptz.pull_frame_pos_start_flag = false
                    ptz.buttons[19].press = false
                    ptz.buttons[20].press = false
                    ptz.buttons[19].button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}" 
                    ptz.buttons[20].button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}" 
                    ptz.pull_frame_timer:stop()
                    msg.info("button id(" .. tostring(act) .. ") name(" .. tostring(btn.tooltip) .. ") release press.")   
                    if (ptz.pull_frame_pos_begin.x == 0 or ptz.pull_frame_pos_begin.y == 0) and (ptz.pull_frame_pos_end.x == 0 or ptz.pull_frame_pos_end.y == 0) then
                        return
                    end
                    
                    -- 使用 script-message 发送到所有客户端
                    mp.commandv("script-message", "ptz-event", 
                                "type=ptz_button_click", 
                                "ptz_button_name=" .. btn.tooltip, 
                                "act=" .. btn.act, 
                                "value=" .. ptz.speed, 
                                "cid=" .. ptz.cid,
                                "body=" .. ptz.body,
                                "sessionid=" .. ptz.sessionid,
                                "win_w=" .. ptz.win_width,
                                "win_h=" .. ptz.win_height,
                                "center_x=" .. math.floor((ptz.pull_frame_pos_end.x + ptz.pull_frame_pos_begin.x) / 2),
                                "center_y=" .. math.floor((ptz.pull_frame_pos_end.y + ptz.pull_frame_pos_begin.y) / 2),
                                "zoom_w=" .. math.abs(ptz.pull_frame_pos_end.x - ptz.pull_frame_pos_begin.x),
                                "zoom_h=" .. math.abs(ptz.pull_frame_pos_end.y - ptz.pull_frame_pos_begin.y),
                                "timestamp=" .. os.time())
                    break;
                else
                    btn.press = true
                    ptz.pull_frame_pos_start_flag = true
                    btn.button_style = "{\\an7\\bord1\\c&HFF0000&\\alpha&H00&}" 
                    ptz.pull_frame_pos_begin.x = 0         
                    ptz.pull_frame_pos_begin.y = 0 
                    ptz.pull_frame_pos_end.x = 0         
                    ptz.pull_frame_pos_end.y = 0 
                    msg.info("button id(" .. tostring(act) .. ") name(" .. tostring(btn.tooltip) .. ") is pressed.")   
                    return
                end
            end
            
            if act == 26 then -- 画面旋转内部实现
                msg.info("button id(" .. tostring(act) .. ") name(" .. tostring(btn.tooltip) .. ") is pressed.")
                rotate_video()
                return
            end
            
            if act == 28 then -- 静音按键需要有颜色确认状态
                if btn.press then
                    btn.press = false
                    btn.button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}" 
                    mp.commandv("script-message", "ptz-event", 
                                "type=ptz_button_click", 
                                "ptz_button_name=" .. btn.tooltip, 
                                "act=" .. btn.act, 
                                "value=" .. ptz.speed, 
                                "cid=" .. ptz.cid, 
                                "mute=false",
                                "body=" .. ptz.body,
                                "sessionid=" .. ptz.sessionid,
                                "timestamp=" .. os.time())
                    break;
                else 
                    btn.press = true
                    btn.button_style = "{\\an7\\bord1\\c&HFF0000&\\alpha&H00&}" 
                    mp.commandv("script-message", "ptz-event", 
                                "type=ptz_button_click", 
                                "ptz_button_name=" .. btn.tooltip, 
                                "act=" .. btn.act, 
                                "value=" .. ptz.speed, 
                                "mute=true",
                                "cid=" .. ptz.cid,
                                "body=" .. ptz.body,
                                "sessionid=" .. ptz.sessionid,
                                "timestamp=" .. os.time())
                    break;
                end
            end

            if act == 21 and ptz.speed < 10 then
                ptz.speed = ptz.speed + 1
                return
            elseif act == 22 and ptz.speed > 0 then
                ptz.speed = ptz.speed - 1
                return
            end   
            -- 使用 script-message 发送到所有客户端
            mp.commandv("script-message", "ptz-event", 
                        "type=ptz_button_click", 
                        "ptz_button_name=" .. btn.tooltip, 
                        "act=" .. btn.act, 
                        "value=" .. ptz.speed, 
                        "cid=" .. ptz.cid,
                        "body=" .. ptz.body,
                        "sessionid=" .. ptz.sessionid,
                        "timestamp=" .. os.time())
            break;
        end
    end
end

-- 处理鼠标事件
local function handle_mouse_click(mouse_event)
    local current_time = mp.get_time() * 1000
    local time_diff = current_time - ptz.last_click_time
    local x, y = mp.get_mouse_pos()   
    
    msg.info("mouse_click 左键 点击事件 ！")
    -- 检查是否为双击：时间间隔小于阈值且坐标接近
    if time_diff < ptz.double_click_time and math.abs(x - ptz.last_click_x) < 10 and math.abs(y - ptz.last_click_y) < 10 then
        -- 检测到双击
        mp.osd_message("Double-click detected!", 1)
        
        -- 重置单击计时器（避免单击事件被触发）
        if ptz.click_timer then
            ptz.click_timer:stop()
            ptz.click_timer = nil
        end

        -- 使用 script-message 发送到所有客户端 切换全屏状态
    	local is_fullscreen = mp.get_property_bool("fullscreen")
        if is_fullscreen then
            msg.info("fullscreen status is true.")
            mp.commandv("script-message", "ptz-event", 
                "fullscreen=true",  
                "cid=" .. ptz.cid,
                "sessionid=" .. ptz.sessionid)
        else
            msg.info("fullscreen status is false.")
            mp.commandv("script-message", "ptz-event", 
                "fullscreen=false",  
                "cid=" .. ptz.cid,
                "sessionid=" .. ptz.sessionid)
        end
    else
        -- 延迟执行单击事件（等待可能的第二次点击）
        if ptz.click_timer then
            ptz.click_timer:stop()
        end
        ptz.click_timer = mp.add_timeout(ptz.double_click_time / 1000, function()
            -- 执行单击逻辑（如果有需要）
            -- mp.osd_message("Single-click", 0.5)
            ptz.click_timer = nil
            handle_mouse_single_click("on_mouse_single_click")
        end)
    end
    
    -- 更新上次点击信息
    ptz.last_click_time = current_time
    ptz.last_click_x = x
    ptz.last_click_y = y
end

function handle_quit_full_screen()
    local is_fullscreen = mp.get_property_native("fullscreen")
    if is_fullscreen then
        mp.set_property_native("fullscreen", false)
    end
end


function handle_mouse_right_click(mouse_event)
    if ptz.buttons[19].press or ptz.buttons[20].press then
        local x, y = mp.get_mouse_pos()
        if ptz.pull_frame_pos_begin.x == 0 and ptz.pull_frame_pos_begin.y == 0 then
            ptz.pull_frame_pos_begin.x = x
            ptz.pull_frame_pos_begin.y = y
        elseif ptz.pull_frame_pos_end.x == 0 and ptz.pull_frame_pos_end.y == 0 then
            ptz.pull_frame_pos_end.x = x
            ptz.pull_frame_pos_end.y = y
        else
            msg.info("获得鼠标右键事件，重复右键，当前区域已经选择具体如下: "
            .. ", x1:y1 = " .. tostring(ptz.pull_frame_pos_begin.x) .. ":" .. tostring(ptz.pull_frame_pos_begin.y)
            .. ", x2:y2 = " .. tostring(ptz.pull_frame_pos_end.x) .. ":" .. tostring(ptz.pull_frame_pos_end.y))
            return
        end
    end

    if (ptz.pull_frame_pos_begin.x ~= 0 or ptz.pull_frame_pos_begin.y ~= 0) and (ptz.pull_frame_pos_end.x ~= 0 or ptz.pull_frame_pos_end.y ~= 0) then
        msg.info("获得鼠标右键事件，事件类别: " .. mouse_event
        .. ", x1:y1 = " .. tostring(ptz.pull_frame_pos_begin.x) .. ":" .. tostring(ptz.pull_frame_pos_begin.y)
        .. ", x2:y2 = " .. tostring(ptz.pull_frame_pos_end.x) .. ":" .. tostring(ptz.pull_frame_pos_end.y))
        if ptz.pull_frame_timer then
            msg.info("启动显示绘制拉框区域的虚线矩形框.")
            ptz.pull_frame_timer:resume()
        end
    end
end

-- ========== 按钮点击处理函数 ==========
function handle_button_click(button_id)
    msg.info("PTZ 按钮被点击, button_id: " .. button_id)
end

-- ========== 执行 PTZ 命令 ==========
function execute_ptz_command(button_id)

end

-- ========== 初始化函数 ==========
function ptz_init()
    if ptz.initialized then return end
    
    -- 创建定时器（但不启动）
    ptz.timer = mp.add_periodic_timer(0.1, function()
        if ptz.visible then
            draw_ptz_panel()
        end
    end)
    ptz.timer:stop()  -- 初始为停止状态
    
    -- 创建定时器（但不启动）
    ptz.pull_frame_timer = mp.add_periodic_timer(0.1, function()
        if ptz.pull_frame_pos_start_flag and (ptz.pull_frame_pos_begin.x ~= 0 or ptz.pull_frame_pos_begin.y ~= 0) and (ptz.pull_frame_pos_end.x ~= 0 or ptz.pull_frame_pos_end.y ~= 0) then
            draw_ptz_panel()
        end
    end)
    ptz.pull_frame_timer:stop()  -- 初始为停止状态
    
    -- 初始化共享内存文件
    init_shm_files()
    
    ptz.initialized = true
    msg.info("PTZ 系统初始化完成")
end

-- ========== 面板显示/切换函数 ==========
function toggle_ptz_panel()
    msg.info("切换 PTZ 面板, 当前状态: " .. tostring(ptz.visible))
    
    -- 确保已初始化
    if not ptz.initialized then
        ptz_init()
    end
    
    -- 切换状态
    ptz.visible = not ptz.visible
    
    -- 发送面板状态事件
    if ptz.visible then
        notify_cpp("panel_show")
    else
        notify_cpp("panel_hide")
    end
    
    if ptz.visible then
        show_ptz_panel()
    else
        hide_ptz_panel()
    end
    
    mp.osd_message("PTZ 面板 " .. (ptz.visible and "显示" or "隐藏"), 0.5)
end

function show_ptz_panel()
    msg.info("显示 PTZ 面板")
    
    if ptz.timer then
        ptz.timer:resume()
    end
    
    draw_ptz_panel()
end

function hide_ptz_panel()
    msg.info("隐藏 PTZ 面板")
    
    if ptz.timer then
        ptz.timer:stop()
    end
    
    local w, h = mp.get_osd_size()
    if type(w) ~= "number" then w = tonumber(w) or 0 end
    if type(h) ~= "number" then h = tonumber(h) or 0 end
    w = math.floor(w)
    h = math.floor(h)
    
    mp.set_osd_ass(w, h, "")
end

function little_window_scale_ptz_panel(w, h)
    local panel_width = ptz.panel_width
    local panel_height = ptz.panel_height
    local is_change_size = false
    if w < ptz.panel_width and  w >= 210 then -- 宽缩放
        panel_width = math.floor(ptz.panel_width * 9 / 10)     
        ptz.frameslice = 0
    elseif w >= ptz.panel_width and w <= g_panel_width then -- 宽缩放
        panel_width = math.floor(w * 9 / 10)        
        ptz.frameslice = 0
    elseif w >= ptz.panel_width and w > g_panel_width then -- 宽缩放
        panel_width = g_panel_width
        ptz.frameslice = 10
    end

    if panel_width ~= ptz.panel_width then
        is_change_size = true
    end
    ptz.panel_width = panel_width;
    
    if h < ptz.panel_height and h >= 160 then -- 高缩放
        panel_height = math.floor(ptz.panel_height * 9 / 10)
    elseif h >= ptz.panel_height and h <= g_panel_height then -- 高缩放
        panel_height = math.floor(h * 9 / 10)
    elseif h >= ptz.panel_height and h > g_panel_height then -- 高缩放
        panel_height = g_panel_height
    end
    
    if panel_height ~= ptz.panel_height then
        is_change_size = true
    end
    ptz.panel_height = panel_height;

    return is_change_size
end

function little_window_scale_ptz_button(w, h, inValue, w_h_flag)
    local iRet = inValue
    if WIDTH_SCALE == w_h_flag and w <= g_panel_width then -- 宽缩放
        iRet = math.floor(inValue * ptz.panel_width / g_panel_width)
    elseif HEIGHT_SCALE == w_h_flag and h <= g_panel_height then -- 高缩放        
        iRet = math.floor(inValue * ptz.panel_height / g_panel_height)
    end
    return iRet
end


-- ========== 绘制面板 ==========
function draw_ptz_panel()
    if not ptz.visible then return end
    
    local w, h = mp.get_osd_size()
    if w == 0 or h == 0 then return end
    
--    msg.info("draw_ptz_panel get_osd_size.w = " .. tostring(w))
--    msg.info("draw_ptz_panel get_osd_size.h = " .. tostring(h))
    local a = ass.ass_new()

    -- 先通过窗口，自适应缩放ptz面板大小
    local is_change_size = little_window_scale_ptz_panel(w, h)
    
    -- 面板尺寸和位置
    local panel_x = w - ptz.panel_width - ptz.frameslice 
    local panel_y = 0

    if ptz.win_width ~= w then
        ptz.win_width = w
    end

    if ptz.win_height ~= h then
        ptz.win_height = h
    end

    if ptz.pull_frame_pos_start_flag then
    end
        render_my_elements(a)
    
    -- 半透明背景
    a:new_event()
    a:pos(panel_x, panel_y)
    a:append("{\\an7\\bord2\\c&H000000&\\alpha&H80&}")
    a:draw_start()
    a:rect_cw(0, 0, ptz.panel_width, ptz.panel_height)
    a:draw_stop()
    
    -- 标题栏
    a:new_event()
    a:pos(panel_x + 10, panel_y + 5)
    a:append("{\\an7\\c&HFFFFFF&\\fs18}PTZ 控制面板")
        
    -- 速度显示
    a:new_event()
    a:pos(panel_x + 100, panel_y + 8)
    a:append(string.format("{\\an7\\c&HFFFFFF&\\fs16}速度: %d/10", ptz.speed))
    
    -- 状态显示
    -- local status_color = ptz.enabled and "00FF00" or "FF0000"
    -- local status_text = ptz.enabled and "已启用" or "已禁用"
    -- a:new_event()
    -- a:pos(panel_x + 200, panel_y + 8)
    -- a:append(string.format("{\\an7\\c&H%s&\\fs14}● %s", status_color, status_text))

    -- 获取并显示视频原始宽度和高度
    local video_width = mp.get_property_number("width")
    local video_height = mp.get_property_number("height")
    a:new_event()
    a:pos(panel_x + 160, panel_y + 8)
    a:append(string.format("{\\an7\\c&HFFFFFF&\\fs16}分辨率: %dx%d", video_width, video_height))
    
    -- 方向控制区
    local split_w_len = little_window_scale_ptz_button(w, h, 20, WIDTH_SCALE)       -- 横向分割 宽度 默认20
    local split_h_len = little_window_scale_ptz_button(w, h, 10, HEIGHT_SCALE)      -- 纵向分割 高度 默认10
    local btn_size = little_window_scale_ptz_button(w, h, 40, HEIGHT_SCALE)         -- 云台控制按键 实际占用的方格 正方形的边长
    local btn_space = little_window_scale_ptz_button(w, h, 45, HEIGHT_SCALE)        -- 云台控制按键 准备的最大方格 正方形的边长
    ptz.close_btn_size = math.floor(btn_size * 4 / 5) -- 业务结束按键 正方形的边长
    local btn_space2 = 2 * btn_space
    local btn_y_split_space2 = 2 * btn_space + split_h_len      -- 包含纵向分割间隙 第3排的起点
    local btn_space3 = 3 * btn_space
    local btn_x_split_space3 = 3 * btn_space + split_w_len      -- 包含横向分割间隙 第4排的起点
    local btn_y_split_space3 = 3 * btn_space + split_h_len      -- 包含纵向分割间隙 第4排的起点
    local btn_space4 = 4 * btn_space
    local btn_x_split_space4 = 4 * btn_space + split_w_len      -- 包含横向分割间隙 第5排的起点
    local btn_y_split_space4 = 4 * btn_space + split_h_len      -- 包含纵向分割间隙 第5排的起点
    local btn_space5 = 5 * btn_space
    local btn_x_split_space5 = 5 * btn_space + split_w_len      -- 包含横向分割间隙 第6排的起点
    local grid_x = panel_x + ptz.startX             -- ptz控制面板上 绘制按键的起始位置 x坐标
    local grid_y = panel_y + ptz.startY             -- ptz控制面板上 绘制按键的起始位置 y坐标

    -- 计算视频上墙、下墙、旋转、截图、静音4个按键的长度、间隔
    local bottom_btn_space = little_window_scale_ptz_button(w, h, math.floor(ptz.panel_width / 5), WIDTH_SCALE) - 1 -- ptz控制面板上 最底端功能按键 准备的最大宽
    local bottom_btn_space2 = 2 * bottom_btn_space
    local bottom_btn_space3 = 3 * bottom_btn_space
    local bottom_btn_space4 = 4 * bottom_btn_space
    local bottom_btn_w = math.floor(bottom_btn_space * 9 / 10) - 1                -- ptz控制面板上 最底端功能按键 实际占用的宽
    local bottom_btn_h = little_window_scale_ptz_button(w, h, 30, HEIGHT_SCALE)   -- ptz控制面板上 最底端功能按键 实际占用的高

    -- msg.info("split_w: " .. split_w_len .. ", split_h: " .. split_h_len .. ", btn_size: " .. btn_size .. ", btn_space: " .. btn_space
    -- .. ", ptz.close_btn_size: " .. ptz.close_btn_size .. ", bm_btn_space: " .. bottom_btn_space .. ", bm_btn_w: " .. bottom_btn_w .. ", bm_btn_h: " .. bottom_btn_h
    -- .. ", w:h= " .. w .. " x " .. h .. ", ptz.w:ptz.h= " .. ptz.panel_width .. " x " .. ptz.panel_height .. ",startX:" .. ptz.startX .. ",startY:" .. ptz.startY) 

    -- 定义 PTZ 按钮布局
    -- 第一行：方向控制
    if not ptz.buttons[11] or is_change_size then 
    ptz.buttons[11] = 
        {x = 0, y = 0, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-upleft",  icon = "↖", tooltip = "左上", act = 11,
        posX_Min = 0, posX_Max = btn_size, posY_Min = 0, posY_Max = btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[1] or is_change_size then
        ptz.buttons[1] = 
        {x = btn_space, y = 0, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-up",  icon = "↑", tooltip = "上", act = 1,
        posX_Min = btn_space, posX_Max = btn_space + btn_size, posY_Min = 0, posY_Max = btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[13] or is_change_size then
        ptz.buttons[13] = 
        {x = btn_space2, y = 0, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-upright", icon = "↗", tooltip = "右上", act = 13,
        posX_Min = btn_space2, posX_Max = btn_space2 + btn_size, posY_Min = 0, posY_Max = btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第二行：方向控制
    if not ptz.buttons[3] or is_change_size then
        ptz.buttons[3] = 
        {x = 0, y = btn_space, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-left",    icon = "←", tooltip = "左", act = 3,
        posX_Min = 0, posX_Max = btn_size, posY_Min = btn_space, posY_Max = btn_space + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[15] or is_change_size then
        ptz.buttons[15] = 
        {x = btn_space, y = btn_space, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-stop",    icon = "●", tooltip = "停止", act = 15,
        posX_Min = btn_space, posX_Max = btn_space + btn_size, posY_Min = btn_space, posY_Max = btn_space + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[4] or is_change_size then
        ptz.buttons[4] = 
        {x = btn_space2, y = btn_space, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-right",   icon = "→", tooltip = "右", act = 4,
        posX_Min = btn_space2, posX_Max = btn_space2 + btn_size, posY_Min = btn_space, posY_Max = btn_space + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第三行：方向控制
    if not ptz.buttons[12] or is_change_size then
        ptz.buttons[12] = 
        {x = 0, y = btn_space2, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-downleft",  icon = "↙", tooltip = "左下", act = 12,
        posX_Min = 0, posX_Max = btn_size, posY_Min = btn_space2, posY_Max = btn_space2 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[2] or is_change_size then
        ptz.buttons[2] = 
        {x = btn_space, y = btn_space2, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-down",    icon = "↓", tooltip = "下", act = 2,
        posX_Min = btn_space, posX_Max = btn_space + btn_size, posY_Min = btn_space2, posY_Max = btn_space2 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[14] or is_change_size then
        ptz.buttons[14] = 
        {x = btn_space2, y = btn_space2, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-downright", icon = "↘", tooltip = "右下", act = 14,
        posX_Min = btn_space2, posX_Max = btn_space2 + btn_size, posY_Min = btn_space2, posY_Max = btn_space2 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第一列：调焦控制
    if not ptz.buttons[5] or is_change_size then
        ptz.buttons[5] = 
        {x = btn_x_split_space3, y = 0, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-zoomin",  icon = "T+", tooltip = "调焦+", act = 5,
        posX_Min = btn_x_split_space3, posX_Max = btn_x_split_space3 + btn_size, posY_Min = 0, posY_Max = btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[6] or is_change_size then
        ptz.buttons[6] = 
        {x = btn_x_split_space3, y = btn_space, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-zoomout", icon = "T-", tooltip = "调焦-", act = 6,
        posX_Min = btn_x_split_space3, posX_Max = btn_x_split_space3 + btn_size, posY_Min = btn_space, posY_Max = btn_space + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第二列：聚焦控制
    if not ptz.buttons[7] or is_change_size then
        ptz.buttons[7] = 
        {x = btn_x_split_space4, y = 0, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-zoomin",  icon = "J+", tooltip = "聚焦+", act = 7,
        posX_Min = btn_x_split_space4, posX_Max = btn_x_split_space4 + btn_size, posY_Min = 0, posY_Max = btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[8] or is_change_size then
        ptz.buttons[8] = 
        {x = btn_x_split_space4, y = btn_space, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-zoomout", icon = "J-", tooltip = "聚焦-", act = 8,
        posX_Min = btn_x_split_space4, posX_Max = btn_x_split_space4 + btn_size, posY_Min = btn_space, posY_Max = btn_space + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第三列：光圈控制
    if not ptz.buttons[9] or is_change_size then
        ptz.buttons[9] = 
        {x = btn_x_split_space5, y = 0, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-zoomin",  icon = "G+", tooltip = "光圈+", act = 9,
        posX_Min = btn_x_split_space5, posX_Max = btn_x_split_space5 + btn_size, posY_Min = 0, posY_Max = btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[10] or is_change_size then
        ptz.buttons[10] = 
        {x = btn_x_split_space5, y = btn_space, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-zoomout", icon = "G-", tooltip = "光圈-", act = 10,
        posX_Min = btn_x_split_space5, posX_Max = btn_x_split_space5 + btn_size, posY_Min = btn_space, posY_Max = btn_space + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第二段 第一列：拉框控制
    if not ptz.buttons[19] or is_change_size then
        ptz.buttons[19] = 
        {x = btn_x_split_space3, y = btn_y_split_space2, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-zoomin",  icon = "L+", tooltip = "拉框+", act = 19, press = flase,
        posX_Min = btn_x_split_space3, posX_Max = btn_x_split_space3 + btn_size, posY_Min = btn_y_split_space2, posY_Max = btn_y_split_space2 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[20] or is_change_size then
        ptz.buttons[20] = 
        {x = btn_x_split_space3, y = btn_y_split_space3, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-zoomout", icon = "L-", tooltip = "拉框-", act = 20, press = flase,
        posX_Min = btn_x_split_space3, posX_Max = btn_x_split_space3 + btn_size, posY_Min = btn_y_split_space3, posY_Max = btn_y_split_space3 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第四行：预置位
    if not ptz.buttons[16] or is_change_size then
        ptz.buttons[16] = 
        {x = 0, y = btn_y_split_space3, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-setpot", icon = "S", tooltip = "设置预置点", act = 16,
        posX_Min = 0, posX_Max = btn_size, posY_Min = btn_y_split_space3, posY_Max = btn_y_split_space3 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[17] or is_change_size then
        ptz.buttons[17] = 
        {x = btn_space, y = btn_y_split_space3, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-usepot", icon = "D", tooltip = "调用预置点", act = 17,
        posX_Min = btn_space, posX_Max = btn_space + btn_size, posY_Min = btn_y_split_space3, posY_Max = btn_y_split_space3 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[18] or is_change_size then
        ptz.buttons[18] = 
        {x = btn_space2, y = btn_y_split_space3, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-clearpot", icon = "C", tooltip = "清空预置点", act = 18,
        posX_Min = btn_space2, posX_Max = btn_space2 + btn_size, posY_Min = btn_y_split_space3, posY_Max = btn_y_split_space3 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第二段 第二列：速度控制按键
    if not ptz.buttons[21] or is_change_size then
        ptz.buttons[21] = 
        {x = btn_x_split_space4, y = btn_y_split_space2, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-speed_add",  icon = "s+", tooltip = "速度+", act = 21, press = flase,
        posX_Min = btn_x_split_space4, posX_Max = btn_x_split_space4 + btn_size, posY_Min = btn_y_split_space2, posY_Max = btn_y_split_space2 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    if not ptz.buttons[22] or is_change_size then
        ptz.buttons[22] = 
        {x = btn_x_split_space4, y = btn_y_split_space3, w = btn_size, h = btn_size, cmd = "script-binding osc-ptz-speed-dec", icon = "s-", tooltip = "速度-", act = 22, press = flase,
        posX_Min = btn_x_split_space4, posX_Max = btn_x_split_space4 + btn_size, posY_Min = btn_y_split_space3, posY_Max = btn_y_split_space3 + btn_size ,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    -- 第二段 第三列：视频分发按键
    if not ptz.buttons[23] or is_change_size then
        ptz.buttons[23] = 
        {x = btn_x_split_space5, y = btn_y_split_space2, w = btn_size, h = btn_size + btn_space, cmd = "script-binding osc-ptz-video-dispatch", icon = "视频\\N分发", tooltip = "视频分发", act = 23, press = flase,
        posX_Min = btn_x_split_space5, posX_Max = btn_x_split_space5 + btn_size, posY_Min = btn_y_split_space2, posY_Max = btn_y_split_space3 + btn_size,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
        
    -- 第五行: 上墙按键
    if not ptz.buttons[24] or is_change_size then
        ptz.buttons[24] = 
        {x = 0, y = btn_y_split_space4, w = bottom_btn_w, h = bottom_btn_h, cmd = "script-binding osc-ptz-setpot", icon = "upwall", tooltip = "上墙", act = 24,
        posX_Min = 0, posX_Max = bottom_btn_w, posY_Min = btn_y_split_space4, posY_Max = btn_y_split_space4 + bottom_btn_h,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    -- 第五行: 下墙按键
    if not ptz.buttons[25] or is_change_size then
        ptz.buttons[25] = 
        {x = bottom_btn_space, y = btn_y_split_space4, w = bottom_btn_w, h = bottom_btn_h, cmd = "script-binding osc-ptz-usepot", icon = "downwall", tooltip = "下墙", act = 25,
        posX_Min = bottom_btn_space, posX_Max = bottom_btn_space + bottom_btn_w, posY_Min = btn_y_split_space4, posY_Max = btn_y_split_space4 + bottom_btn_h,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    -- 第五行: 画面旋转按键
    if not ptz.buttons[26] or is_change_size then
        ptz.buttons[26] = 
        {x = bottom_btn_space2, y = btn_y_split_space4, w = bottom_btn_w, h = bottom_btn_h, cmd = "script-binding osc-ptz-usepot", icon = "rotate", tooltip = "画面旋转", act = 26,
        posX_Min = bottom_btn_space2, posX_Max = bottom_btn_space2 + bottom_btn_w, posY_Min = btn_y_split_space4, posY_Max = btn_y_split_space4 + bottom_btn_h,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    -- 第五行: 画面截图按键
    if not ptz.buttons[27] or is_change_size then
        ptz.buttons[27] = 
        {x = bottom_btn_space3, y = btn_y_split_space4, w = bottom_btn_w, h = bottom_btn_h, cmd = "script-binding osc-ptz-usepot", icon = "snip", tooltip = "画面截图", act = 27,
        posX_Min = bottom_btn_space3, posX_Max = bottom_btn_space3 + bottom_btn_w, posY_Min = btn_y_split_space4, posY_Max = btn_y_split_space4 + bottom_btn_h,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end

    -- 第五行: 静音按键
    if not ptz.buttons[28] or is_change_size then
        ptz.buttons[28] = 
        {x = bottom_btn_space4, y = btn_y_split_space4, w = bottom_btn_w, h = bottom_btn_h, cmd = "script-binding osc-ptz-usepot", icon = "mute", tooltip = "静音", act = 28, press = flase,
        posX_Min = bottom_btn_space4, posX_Max = bottom_btn_space4 + bottom_btn_w, posY_Min = btn_y_split_space4, posY_Max = btn_y_split_space4 + bottom_btn_h,
        button_style = "{\\an7\\bord1\\c&H444444&\\alpha&H00&}"}
    end
    
    -- 关闭按键显示
    if not ptz.buttons[29] or is_change_size then
        ptz.buttons[29] = 
        {x = ptz.panel_width + ptz.frameslice - ptz.startX - ptz.close_btn_size, y = 0 - ptz.startY, w = ptz.close_btn_size , h = ptz.close_btn_size, cmd = "script-binding osc-ptz-close",  icon = "X", tooltip = "结束业务", act = 29,
        posX_Min = ptz.panel_width + ptz.frameslice - ptz.startX - ptz.close_btn_size, posX_Max = ptz.panel_width + ptz.frameslice - ptz.startX,
        posY_Min = 0 - ptz.startY, posY_Max = 0 - ptz.startY + ptz.close_btn_size,
        button_style = "{\\an7\\bord2\\c&HFF3333&\\1c&HFFFFFF&\\alpha&H00&}"}
    end
        
    for act, btn in ipairs(ptz.buttons) do
        local x = grid_x + btn.x
        local y = grid_y + btn.y
        
        -- msg.info("PTZ 面板 绘制(\"" .. btn.tooltip .. "\")按键, X=" .. x .. ", Y=" .. y .. ", Width=" .. btn.w .. ", Height=" .. btn.h)
        
        -- 按钮背景
        a:new_event()
        a:pos(x, y)
        a:append(btn.button_style)
        a:draw_start()
        a:rect_cw(0, 0, btn.w, btn.h)
        a:draw_stop()
        
        -- 按钮文字/图标
        a:new_event()
        a:pos(x + math.floor(btn.w/2), y + math.floor(btn.h/2))
        a:append(string.format("{\\an5\\c&HFFFFFF&\\fs%d}%s", 
                btn.h > 30 and 20 or 16, btn.icon))
    end
    
    mp.set_osd_ass(w, h, a.text)
end

-- ========== PTZ 面板 鼠标事件处理函数 ==========
function on_mouse_click() handle_mouse_click("on_mouse_click") end
function on_mouse_move() handle_mouse_move() end
-- function on_mouse_drag_start() handle_mouse_single_click("ptz_on_mouse_drag_start") end
-- function on_mouse_drag_end() handle_mouse_single_click("ptz_on_mouse_drag_end") end
-- function on_mouse_leave() handle_mouse_single_click("ptz_on_mouse_leave") end

function on_right_button_down() handle_mouse_right_click("on_mouse_right_button_down") end
function on_quit_full_screen() handle_quit_full_screen() end

-- ptz 速度控制 速度+
function ptz_speed_up()
    ptz.speed = math.min(ptz.speed + 1, 10)
    if ptz.visible then draw_ptz_panel() end
    mp.osd_message("PTZ速度: " .. ptz.speed, 0.5)
    handle_button_click("speed_up")
end

-- ptz 速度控制 速度+
function ptz_speed_down()
    ptz.speed = math.max(ptz.speed - 1, 1)
    if ptz.visible then draw_ptz_panel() end
    mp.osd_message("PTZ速度: " .. ptz.speed, 0.5)
    handle_button_click("speed_down")
end

-- ptz 界面启动停止切换
function toggle_ptz()
    ptz.enabled = not ptz.enabled
    if ptz.visible then draw_ptz_panel() end
    mp.osd_message("PTZ " .. (ptz.enabled and "已启用" or "已禁用"), 1)
    handle_button_click(ptz.enabled and "enable" or "disable")
end

-- ptz 刷新显示视频分辨率
function toggle_update_resolution()
    if ptz.visible then draw_ptz_panel() end
    mp.osd_message("PTZ update resolution", 1)
    handle_button_click("update_resolution")
end

-- ========== 获得视频业务cid处理函数 ==========
function on_get_ptz_cid(args)
    msg.info("获得ptz业务的cid: " .. args)
    -- 使用模式匹配提取cid值
    local cid = string.match(args, "cid=(%d+)")
    if cid then
        ptz.cid = tonumber(cid)
        msg.info("成功提取cid: " .. ptz.cid)
    else
        msg.warn("未能从参数中提取cid: " .. args)
    end
end

-- ========== 获得视频业务cid处理函数 ==========
function on_get_ptz_session_id(args)
    msg.info("获得ptz业务的session_id: " .. args)
    -- 使用模式匹配提取cid值
    local sessionid = string.match(args, "sessionid=(%d+)")
    if sessionid then
        ptz.sessionid = tonumber(sessionid)
        msg.info("成功提取sessionid: " .. ptz.sessionid)
    else
        msg.warn("未能从参数中提取sessionid: " .. args)
    end
end

-- ========== 窗口大小变化处理 ==========
function handle_resize()
    if ptz.visible then
        draw_ptz_panel()
    end
end

-- ========== 注册所有鼠标事件和快捷键 ==========
function register_all()
    msg.info("注册 PTZ 事件和快捷键")
    
    -- 移除旧绑定
    pcall(function() mp.remove_key_binding("ptz-panel") end)
    pcall(function() mp.remove_key_binding("ptz-toggle") end)
    pcall(function() mp.remove_key_binding("ptz-speed-up") end)
    pcall(function() mp.remove_key_binding("ptz-speed-down") end)
    pcall(function() mp.remove_key_binding("quit_full_screen") end)

    -- 注册新绑定
    mp.add_key_binding("Ctrl+p", "ptz-panel", toggle_ptz_panel)
    mp.add_key_binding("Ctrl+t", "ptz-toggle", toggle_ptz)
    mp.add_key_binding("Ctrl+=", "ptz-speed-up", ptz_speed_up)
    mp.add_key_binding("Ctrl+-", "ptz-speed-down", ptz_speed_down)
    mp.add_key_binding("Ctrl+r", "ptz-update_resolution", toggle_update_resolution)
    mp.add_key_binding("ESC", "quit_full_screen", on_quit_full_screen)
    

    -- mp.add_forced_key_binding("mouse_btn0", "ptz-mouse-click", on_mouse_click)
    mp.add_forced_key_binding("mouse_move", "ptz-mouse-move", on_mouse_move)
    -- mp.add_forced_key_binding("mouse_btn0_down", "ptz-mouse-drag-start", on_mouse_drag_start)
    -- mp.add_forced_key_binding("mouse_btn0_up", "ptz-mouse-drag-end", on_mouse_drag_end)
    -- mp.add_forced_key_binding("mouse_leave", "ptz-mouse-leave", on_mouse_leave)
    
    -- 注册鼠标右键事件 注意：MPV中鼠标右键通常对应 MBTN_RIGHT
    mp.add_forced_key_binding("MBTN_RIGHT", "right-click-down", on_right_button_down)

    -- 绑定鼠标左键
    mp.add_forced_key_binding("MBTN_LEFT", "left-mouse-release", on_mouse_click)

    mp.register_script_message("ptz-event-cid", on_get_ptz_cid);
    mp.register_script_message("ptz-event-session-id", on_get_ptz_session_id);

    -- 注册窗口大小变化事件
    mp.register_event("window-resize", handle_resize)
    
    msg.info("事件注册完成")
end

-- ========== 脚本初始化 ==========
ptz_init()
register_all()

msg.info("========================================")
msg.info("PTZ 控制面板已加载 (OSC事件版)")
msg.info("========================================")
msg.info("Ctrl+p: 显示/隐藏面板")
msg.info("Ctrl+t: 启用/禁用 PTZ")
msg.info("Ctrl+=/-: 调节速度")
msg.info("信号文件: /tmp/ptz_signal")
msg.info("触发文件: /tmp/ptz_trigger")
msg.info("F7: 调试信息, F11: 测试")
msg.info("========================================")
msg.info("OSC按钮绑定已注册，可通过script-binding调用")
msg.info("例如: script-binding osc-ptz-up")
msg.info("========================================")
