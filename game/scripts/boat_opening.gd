class_name BoatOpening
extends Node
## The short opening on the boat: a fade up from black, the keeper holding on,
## Martin's few lines (subtitles, no explanation of the work — the cylinder
## is the tutorial), the boat reaching the dock — then the day begins.
## The player cannot move or fall during this; the camera sways with the boat.

const LINES := [
	{"audio": "voice_boat_1", "text": "There you are. Hold on... the crossing's rough."},
	{"audio": "voice_boat_2", "text": "I'm Martin. That's your island... the light's yours from dusk."},
	{"audio": "voice_boat_3", "text": "Keep this. It's your record... everything you need is on it. Listen to it well."},
	{"audio": "voice_boat_4", "text": "Up the stair. I'll be back in three days... if the sea allows."},
	{"audio": "voice_boat_5", "text": "Welcome to your light, keeper."},
]

var _player: Player
var _island: Island
var _day: DayManager
var _sub: Label
var _fade: ColorRect
var _line_i := 0
var _player_p: AudioStreamPlayer
var _started := false
var done := false                  ## true once the opening is over and the day has begun
var _advancing := false
var _t := 0.0
var _boat_pos: Vector3 = Vector3.ZERO
var _look_yaw := 0.0


func _ready() -> void:
	_sub = Label.new()
	_sub.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	_sub.offset_top = -170
	_sub.offset_left = -460
	_sub.offset_right = 460
	_sub.horizontal_alignment = Control.HORIZONTAL_ALIGNMENT_CENTER
	_sub.add_theme_font_size_override("font_size", 28)
	_sub.add_theme_color_override("font_outline_color", Color.BLACK)
	_sub.add_theme_constant_override("outline_size", 7)
	_sub.visible = false
	add_child(_sub)

	var layer := CanvasLayer.new()
	layer.layer = 30
	add_child(layer)
	_fade = ColorRect.new()
	_fade.color = Color.BLACK
	_fade.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.add_child(_fade)


func start(player: Player, island: Island, day: DayManager) -> void:
	_player = player
	_island = island
	_day = day
	_line_i = 0
	_started = true
	# The boat sits a little way off the dock, at sea level; the keeper holds on.
	_boat_pos = island.walk_points()[0] - island.seaward() * 4.5 + Vector3(0, 1.0, 0)
	_look_yaw = island.spawn_yaw()
	_player.set_physics_process(false)
	_player.move_input = Vector2.ZERO
	_player.position = _boat_pos
	_player.rotation.y = _look_yaw
	_fade.color = Color.BLACK
	_fade.visible = true
	_show_line()


func _show_line() -> void:
	if _line_i >= LINES.size():
		_finish()
		return
	var line: Dictionary = LINES[_line_i]
	_sub.text = line["text"]
	_sub.visible = true
	if _player_p == null:
		_player_p = AudioStreamPlayer.new()
		_player_p.finished.connect(_on_line_done)
		add_child(_player_p)
	_player_p.stream = Audio.stream(line["audio"])
	Audio.route(_player_p)
	_player_p.volume_db = -2.0
	if Audio.muted:
		_advance_soon()             # no playback (headless/tests): keep the lines moving on a timer
	else:
		_player_p.play()


## A one-shot timer that advances the line when the voice cannot play.
func _advance_soon() -> void:
	var t := Timer.new()
	t.one_shot = true
	t.wait_time = 4.0
	t.timeout.connect(_on_line_done)
	add_child(t)
	t.start()


func _on_line_done() -> void:
	if _advancing:
		return
	_advancing = true
	_sub.visible = false
	_line_i += 1
	_t = 0.4
	_show_line()
	_advancing = false


func _finish() -> void:
	if done:
		return
	done = true
	_sub.visible = false
	# Fade out on the boat, then the keeper is ashore at the dock.
	var tw := create_tween()
	tw.tween_property(_fade, "modulate.a", 0.0, 1.1)
	tw.tween_callback(func() -> void:
		_player.position = _island.spawn_point()
		_player.rotation.y = _island.spawn_yaw()
		_player.velocity = Vector3.ZERO
		_player.set_physics_process(true)
		_day.start_morning()
		var tw2 := create_tween()
		tw2.tween_property(_fade, "modulate.a", 1.0, 0.8)
		tw2.tween_callback(func() -> void: _fade.visible = false))


func _process(delta: float) -> void:
	if not _started or done:
		return
	_t += delta
	# The boat rocks: a slow sway of the camera, looking toward the island.
	_player.position = _boat_pos + Vector3(sin(_t * 0.6) * 0.16, sin(_t * 0.9) * 0.05, cos(_t * 0.45) * 0.12)
	_player.rotation.y = _look_yaw + sin(_t * 0.35) * 0.03
