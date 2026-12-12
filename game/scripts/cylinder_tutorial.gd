class_name CylinderTutorial
extends Task
## The phonograph: Martin's recorded instructions. This is the tutorial — the
## keeper listens to the cylinder, and the routine begins. The text of the
## recording shows as subtitles while it plays.

const TEXT := ("Keeper's Instructions. Recorded at the Northern Lighthouse Board station, November, nineteen hundred. " +
	"You are now the keeper of this light. At dusk, trim the wick, fill the lamp, and light it. " +
	"Wind the clockwork at morning, and again at evening. Keep the log: the weather, the ships sighted, the hours of the light. " +
	"Read the code book. The far lights will call you; answer them, and record every exchange. " +
	"Keep the store in order. The tender sails from the mainland when the sea allows. " +
	"If the boat does not come... no one comes. That is all. Keep the light.")

var _player: AudioStreamPlayer
var _sub: Label
var _playing := false
var _advance: Timer


func setup(controls: TouchControls) -> void:
	# Set before the base setup() captures the base prompt.
	kind = "confirm"
	prompt = "Listen to the cylinder"
	title = "Listen to the cylinder"
	sfx = "cylinder_mech"
	super.setup(controls)


func _ready() -> void:
	super._ready()
	_player = AudioStreamPlayer.new()
	_player.stream = Audio.stream("cylinder")
	Audio.route(_player)
	_player.volume_db = 0.0
	_player.finished.connect(_on_done)
	add_child(_player)

	var layer := CanvasLayer.new()
	layer.layer = 25
	add_child(layer)
	_sub = Label.new()
	_sub.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	_sub.offset_top = -210
	_sub.offset_left = -480
	_sub.offset_right = 480
	_sub.horizontal_alignment = Control.HORIZONTAL_ALIGNMENT_CENTER
	_sub.add_theme_font_size_override("font_size", 22)
	_sub.add_theme_color_override("font_outline_color", Color.BLACK)
	_sub.add_theme_constant_override("outline_size", 6)
	_sub.visible = false
	layer.add_child(_sub)


func interact() -> void:
	if _playing:
		return
	_playing = true
	if not Audio.muted:
		Audio.play("cylinder_mech", -8.0)
	_sub.text = TEXT
	_sub.visible = true
	if Audio.muted:
		# No playback (headless/tests): complete on a timer so the tutorial never hangs.
		if _advance == null:
			_advance = Timer.new()
			_advance.one_shot = true
			_advance.timeout.connect(_on_done)
			add_child(_advance)
		_advance.wait_time = 40.0
		_advance.start()
	else:
		_player.play()


func _on_done() -> void:
	if _advance != null and _advance.is_inside_tree():
		_advance.stop()
	_playing = false
	_sub.visible = false
	complete()
