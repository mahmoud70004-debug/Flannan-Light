class_name Diary
extends CanvasLayer
## Christopher's diary. Entries are written automatically at the end of some
## days, with a small notification; reading them is optional (Outlast-style).
## Separate from the official lighthouse log, which is a task.

var entries := {}                ## day -> text
var _notice: Button
var _panel: Panel
var _text: Label
var _close: Button
var _notice_t := 0.0
var _open := false


func _ready() -> void:
	layer = 20
	_notice = Button.new()
	_notice.text = "A diary entry was written — press to read"
	_notice.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	_notice.offset_left = -240.0
	_notice.offset_right = 240.0
	_notice.offset_bottom = -70.0
	_notice.horizontal_alignment = Control.HORIZONTAL_ALIGNMENT_CENTER
	_notice.add_theme_font_size_override("font_size", 24)
	_notice.pressed.connect(open)
	_notice.visible = false
	add_child(_notice)

	_panel = Panel.new()
	_panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	_panel.offset_left = -280.0
	_panel.offset_right = 280.0
	_panel.offset_top = -190.0
	_panel.offset_bottom = 190.0
	_panel.visible = false
	add_child(_panel)
	_text = Label.new()
	_text.position = Vector2(30, 24)
	_text.size = Vector2(500, 300)
	_text.text = ""
	_text.add_theme_font_size_override("font_size", 24)
	_panel.add_child(_text)
	_close = Button.new()
	_close.text = "Close"
	_close.position = Vector2(210, 320)
	_close.size = Vector2(140, 52)
	_close.pressed.connect(close)
	_panel.add_child(_close)


## Writes the day's entry and shows the notification.
func write(day: int, text: String) -> void:
	entries[day] = text
	_notice.visible = true
	_notice_t = 6.0


func _process(delta: float) -> void:
	if _notice_t > 0.0:
		_notice_t -= delta
		if _notice_t <= 0.0:
			_notice.visible = false


## Opens the diary on the latest entry.
func open() -> void:
	if _open or entries.is_empty():
		return
	_open = true
	var latest: int = entries.keys().max()
	_text.text = "Day %d\n\n%s" % [latest, entries[latest]]
	_panel.visible = true


func close() -> void:
	_open = false
	_panel.visible = false
