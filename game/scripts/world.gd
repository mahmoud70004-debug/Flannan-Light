extends Node
## The world: the island, the tower, the keeper and the routine. Phase 2 slice —
## the short boat opening, the cylinder as the tutorial, the first day's tasks,
## sleep, and the atmosphere (old-film audio, gulls, the sea).

const SHADER := preload("res://shaders/dither_palette.gdshader")

## Day 1's diary entry (written automatically at the end of the day).
const DIARY_1 := ("Day 1. The crossing was rough. Martin left the cylinder on the table and sailed on. " +
	"By dusk the lamp was lit — I did what the recording said, and the tower held. " +
	"I have not spoken a word since the boat. I do not think I will.")

var _view: SubViewport
var _post_mat: ShaderMaterial
var _player: Player
var _controls: TouchControls
var _hud: Hud
var _lighthouse: Lighthouse
var _safe := Vector3.ZERO
var _island: Island
var _env: Environment
var _sun: DirectionalLight3D
var _time := "day"
var _vignette := 0.3
var _spawn := Vector3.ZERO
var _weather: WeatherSound
var _indoors := false

var _day: DayManager
var _diary: Diary
var _boat: BoatOpening
var _gulls: GullSpawner
var _tasks: Array = []
var _sleep_fade: ColorRect
var _step_t := 0.0


func _ready() -> void:
	_build_view()
	_build_world()
	_build_ui()
	_apply_settings()
	get_viewport().size_changed.connect(_apply_settings)
	Settings.changed.connect(_apply_settings)
	_setup_game()


# --- render pipeline --------------------------------------------------------

func _build_view() -> void:
	_view = SubViewport.new()
	_view.msaa_3d = Viewport.MSAA_DISABLED
	_view.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED
	_view.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	add_child(_view)

	var layer := CanvasLayer.new()
	layer.layer = 1
	add_child(layer)
	var rect := TextureRect.new()
	rect.texture = _view.get_texture()
	rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	rect.stretch_mode = TextureRect.STRETCH_SCALE
	rect.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_post_mat = ShaderMaterial.new()
	_post_mat.shader = SHADER
	rect.material = _post_mat
	layer.add_child(rect)


func _apply_settings() -> void:
	var vr := get_viewport().get_visible_rect().size
	var h: int = Settings.render_height
	_view.size = Vector2i(maxi(int(round(h * vr.x / maxf(vr.y, 1.0))), 16), h)
	Palettes.apply(_post_mat, Settings.palette)
	_post_mat.set_shader_parameter("brightness", Settings.brightness)
	_post_mat.set_shader_parameter("dither_amount", Settings.dither_amount)
	_post_mat.set_shader_parameter("dither_cell", Settings.dither_cell)
	_post_mat.set_shader_parameter("contrast", Settings.contrast)
	_post_mat.set_shader_parameter("vignette", _vignette)
	_post_mat.set_shader_parameter("rain", 0.0 if _indoors else float(Atmosphere.PRESETS[_time].get("rain", 0.0)))
	_post_mat.set_shader_parameter("grain", 0.05)
	_post_mat.set_shader_parameter("halation", 0.7)
	_post_mat.set_shader_parameter("flicker", 0.035)
	_post_mat.set_shader_parameter("mode", Settings.look_mode)
	_post_mat.set_shader_parameter("edge_strength", 0.10 if Settings.look_mode == 1 else 0.8)
	if _lighthouse:
		_lighthouse.apply_shadows(Settings.shadows)
	if _sun:
		_sun.shadow_enabled = Settings.shadows >= 1
		_sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
		_sun.directional_shadow_max_distance = 80.0
		_sun.shadow_bias = 0.08
		_sun.shadow_normal_bias = 1.2
	if _hud:
		_hud.set_info("%s %s · %s · %dp · shadows %s · %s" % [["CRUNCH", "PHOTO"][Settings.look_mode], Palettes.preset_name(Settings.palette), _time, h, ["off", "sun+window", "sun+window+lantern"][Settings.shadows], BuildInfo.label()])


# --- 3D world ---------------------------------------------------------------

func _build_world() -> void:
	_env = Environment.new()
	var world_env := WorldEnvironment.new()
	world_env.environment = _env
	_view.add_child(world_env)

	_island = Island.new()
	_view.add_child(_island)

	# Sun / moon lights the outdoors (visual layer 1) only; the store room has its own lights.
	_sun = DirectionalLight3D.new()
	_sun.light_cull_mask = 1
	_view.add_child(_sun)

	_lighthouse = Lighthouse.new()
	_lighthouse.position = _island.lighthouse_position()
	_lighthouse.rotation.y = _island.tower_yaw()             # the door faces the landing
	_view.add_child(_lighthouse)
	_island.cut_terrain(_lighthouse.global_transform, Lighthouse.TERRAIN_HOLE)

	_time = "day"
	var t := arg("time")
	if Atmosphere.NAMES.has(t):
		_time = t
	_vignette = Atmosphere.apply(_time, _env, _sun, _island, _lighthouse)

	Audio.set_world(_island)
	_weather = WeatherSound.new()
	_weather.rain = float(Atmosphere.PRESETS[_time].get("rain", 0.0))
	_view.add_child(_weather)

	_player = Player.new()
	_spawn = _island.spawn_point()
	_view.add_child(_player)
	_player.position = _spawn
	_player.rotation.y = _island.spawn_yaw()        # facing the island
	_safe = _spawn
	_debug_spawn()

	# The gulls live in the 3D view, over the sea around the island.
	_gulls = GullSpawner.new()
	_gulls.set_area(_island.lighthouse_position(), 46.0)
	_view.add_child(_gulls)


## A debug option: `?name=value` on the web build, or `-- --name=value` on the command line (screenshots, tests).
static func arg(name: String) -> String:
	if OS.has_feature("web"):
		return str(JavaScriptBridge.eval("new URLSearchParams(location.search).get('%s') || ''" % name))
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--%s=" % name):
			return a.substr(name.length() + 3)
	return ""


## Debug aid: spawn=<view> on the URL or the command line (screenshots, tests). Views:
## dock, stair, gate, door, tower_look, inside, stairs, store, shed, bedroom, top, gallery, pier_top, sky.
func _debug_spawn() -> void:
	var where := arg("spawn")
	var lh := _lighthouse
	var L := func(x: float, y: float, z: float) -> Vector3: return lh.to_global(Vector3(x, y, z))
	var walk := _island.walk_points()
	var up := Vector3(0, 0.1, 0)
	match where:
		"dock":
			_put(walk[1] + up + _island.seaward() * 1.5, walk[3])
		"stair":
			_put(walk[2] + up, walk[4] + Vector3(0, 1.5, 0))
		"gate":
			_put(walk[walk.size() - 1] + up, lh.to_global(Vector3(0, 2.0, 0)))
		"door":
			_put(L.call(0.0, 0.1, Lighthouse.R_BASE + 2.4), L.call(0.0, 1.6, 0.0))
		"tower_look":                                   # the first reference: the tower from below its door, looking up
			_put(L.call(-2.5, 0.1, 9.5), L.call(0.0, 11.0, 0.0))
		"inside":
			_put(L.call(0.3, 0.1, 2.0), L.call(0.0, 1.3, -2.7))
		"stairs":
			var a := Lighthouse.stair_angle(30.0)
			_put(lh.to_global(MeshBuilder.polar(a, 2.25, Lighthouse.stair_y(30.0) + 0.15)),
				lh.to_global(MeshBuilder.polar(a - 60.0, 2.25, Lighthouse.stair_y(90.0) + 1.6)))
		"store":
			_put(L.call(Lighthouse.SHED_STAIR_X, Lighthouse.STORE_FLOOR_Y + 0.1, Lighthouse.STORE_FRONT_Z - 0.9),
				L.call(Lighthouse.SHED_STAIR_X - 1.0, Lighthouse.STORE_FLOOR_Y + 1.0, Lighthouse.STORE_FRONT_Z - 4.5))
		"shed":
			_put(L.call(2.2, 0.1, 0.0), L.call(Lighthouse.SHED_STAIR_X, -1.5, -3.5))
		"bedroom":
			_put(L.call(0.2, 0.1, -3.3), L.call(-0.8, 0.6, -5.6))
		"top":
			_put(L.call(-1.9, Lighthouse.TOP_Y + 0.1, -1.2), L.call(0.0, Lighthouse.TOP_Y + 1.8, 0.0))
		"gallery":
			_put(lh.to_global(MeshBuilder.polar(-80.0, 3.5, Lighthouse.TOP_Y + 0.1)), walk[0])
		"pier_top":                                     # the second reference: the top of the stair, looking down to the sea
			_put(walk[walk.size() - 2] + up, walk[0], -0.42)
		"sky":
			_player.position = _lighthouse.position + Vector3(40.0, 70.0, 80.0)
			_player.rotation.y = 0.5
			_player.look_by(Vector2(0, 700.0), 0.001)
			_player.set_physics_process(false)
			_env.fog_enabled = false
	if where != "":
		_spawn = _player.position
		_safe = _spawn


func _put(pos: Vector3, target: Vector3, pitch := 999.0) -> void:
	_player.position = pos
	var d := target - (pos + Vector3(0, 1.6, 0))
	_player.rotation.y = atan2(-d.x, -d.z)
	_player.set_pitch(pitch if pitch != 999.0 else atan2(d.y, Vector2(d.x, d.z).length()))


# --- UI ----------------------------------------------------------------------

func _build_ui() -> void:
	_hud = Hud.new()
	add_child(_hud)
	var layer := CanvasLayer.new()
	layer.layer = 10
	add_child(layer)
	_controls = TouchControls.new()
	layer.add_child(_controls)
	_controls.look.connect(func(rel: Vector2) -> void: _player.look_by(rel, Settings.look_sensitivity))
	_controls.interact_pressed.connect(_on_interact)
	_controls.menu_pressed.connect(func() -> void: get_tree().change_scene_to_file("res://scenes/title.tscn"))
	_controls.filter_pressed.connect(Settings.cycle_palette)
	_controls.resolution_pressed.connect(Settings.cycle_render_height)
	_controls.shadows_pressed.connect(Settings.cycle_shadows)
	_controls.style_pressed.connect(Settings.toggle_look_mode)

	# A fade overlay for the sleep transitions.
	var fl := CanvasLayer.new()
	fl.layer = 40
	add_child(fl)
	_sleep_fade = ColorRect.new()
	_sleep_fade.color = Color.BLACK
	_sleep_fade.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_sleep_fade.visible = false
	fl.add_child(_sleep_fade)


func _on_interact() -> void:
	if _boat and not _boat.done:
		return
	var t := _player.target()
	if t:
		t.call("interact")


# --- the game: days, tasks, opening -------------------------------------------

func _setup_game() -> void:
	_day = DayManager.new()
	_day.phase_changed.connect(_on_phase_changed)
	_day.day_changed.connect(_on_day_changed)
	add_child(_day)

	_diary = Diary.new()
	add_child(_diary)

	_boat = BoatOpening.new()
	add_child(_boat)

	_build_ground_props()
	_build_tasks()

	# Debug spawns (screenshots, tests) skip the opening and start the routine.
	if arg("spawn") != "":
		_day.start_morning()
	else:
		_boat.start(_player, _island, _day)


## The phonograph and the log desk on the ground floor — the props the tasks use.
func _build_ground_props() -> void:
	var lh := _lighthouse
	var stone := Tex.material(Tex.rock(), 1.0, 1.0, 2.5)
	var wood := Tex.material(Tex.planks(), 1.0, 0.7, 1.6)
	var dark := Tex.material(Tex.planks(), 1.0, 0.45, 1.6)

	# The phonograph on a small table, against the east wall (between the entrance and the oil-store door).
	var px := 2.1
	var pz := 0.4
	_solid_box(lh, Vector3(0.9, 0.08, 0.6), Vector3(px, Lighthouse.FLOOR_Y + 0.75, pz), wood)
	_solid_box(lh, Vector3(0.06, 0.75, 0.06), Vector3(px - 0.38, Lighthouse.FLOOR_Y + 0.4, pz - 0.2), dark)
	_solid_box(lh, Vector3(0.06, 0.75, 0.06), Vector3(px + 0.38, Lighthouse.FLOOR_Y + 0.4, pz - 0.2), dark)
	_solid_box(lh, Vector3(0.06, 0.75, 0.06), Vector3(px - 0.38, Lighthouse.FLOOR_Y + 0.4, pz + 0.2), dark)
	_solid_box(lh, Vector3(0.06, 0.75, 0.06), Vector3(px + 0.38, Lighthouse.FLOOR_Y + 0.4, pz + 0.2), dark)
	_solid_box(lh, Vector3(0.5, 0.16, 0.34), Vector3(px, Lighthouse.FLOOR_Y + 0.87, pz), dark)       # the phonograph body
	_solid_box(lh, Vector3(0.24, 0.1, 0.24), Vector3(px, Lighthouse.FLOOR_Y + 1.02, pz), stone)     # the cylinder on it

	# The log desk against the north wall (clear of the bedroom door), with the logbook and the barometer.
	var dx := -0.8
	var dz := -2.38
	_solid_box(lh, Vector3(0.8, 0.08, 0.5), Vector3(dx, Lighthouse.FLOOR_Y + 0.75, dz), wood)
	for sx in [-0.32, 0.32]:
		for sz in [-0.18, 0.18]:
			_solid_box(lh, Vector3(0.06, 0.75, 0.06), Vector3(dx + sx, Lighthouse.FLOOR_Y + 0.38, dz + sz), dark)
	_solid_box(lh, Vector3(0.34, 0.05, 0.24), Vector3(dx - 0.12, Lighthouse.FLOOR_Y + 0.83, dz), dark)   # the logbook
	_solid_box(lh, Vector3(0.08, 0.34, 0.08), Vector3(dx + 0.16, Lighthouse.FLOOR_Y + 0.96, dz + 0.1), stone)  # the barometer


func _solid_box(parent: Node3D, size: Vector3, pos: Vector3, mat: Material) -> void:
	var body := StaticBody3D.new()
	var box := BoxMesh.new()
	box.size = size
	var mi := MeshInstance3D.new()
	mi.mesh = box
	mi.material_override = mat
	mi.layers = 2
	body.add_child(mi)
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	cs.shape = bs
	body.add_child(cs)
	body.position = pos
	parent.add_child(body)


## The first day's routine: the cylinder (the tutorial), then the lantern-room
## tasks and the log. The routine repeats on the next day (faults come later).
func _build_tasks() -> void:
	for t in _tasks:
		if is_instance_valid(t):
			t.queue_free()
	_tasks.clear()
	var lh := _lighthouse

	var cy := CylinderTutorial.new()
	cy.setup(_controls)
	cy.position = Vector3(2.1, 1.0, 0.4)
	lh.add_child(cy)
	_tasks.append(cy)

	var lens := Task.new()
	lens.title = "Clean the lens"
	lens.prompt = "Hold to clean the lens"
	lens.kind = "hold"
	lens.duration = 2.5
	lens.sfx = "rag"
	lens.setup(_controls)
	lens.position = Vector3(0.0, Lighthouse.TOP_Y + 1.5, -1.3)      # the lantern room: the lens, opposite the door
	lh.add_child(lens)
	_tasks.append(lens)

	var oil := Task.new()
	oil.title = "Oil and wick"
	oil.prompt = "Hold to oil the lamp"
	oil.kind = "hold"
	oil.duration = 2.0
	oil.sfx = "oil"
	oil.setup(_controls)
	oil.position = Vector3(1.13, Lighthouse.TOP_Y + 1.0, 0.65)      # the lantern room: the oil can and wick
	lh.add_child(oil)
	_tasks.append(oil)

	var clock := Task.new()
	clock.title = "Wind the clockwork"
	clock.prompt = "Hold to wind the clockwork"
	clock.kind = "hold"
	clock.duration = 2.5
	clock.sfx = "wind_clack"
	clock.setup(_controls)
	clock.position = Vector3(-1.13, Lighthouse.TOP_Y + 1.2, 0.65)   # the lantern room: the clockwork
	lh.add_child(clock)
	_tasks.append(clock)

	var log := Task.new()
	log.title = "Write the log"
	log.prompt = "Press to write the log"
	log.kind = "confirm"
	log.sfx = "log"
	log.setup(_controls)
	log.position = Vector3(-0.8, 1.0, -2.05)                        # the log desk by the north wall
	lh.add_child(log)
	_tasks.append(log)

	_day.setup(_tasks)


func _on_phase_changed(phase: String) -> void:
	if phase == "sleep":
		_begin_sleep()


func _on_day_changed(day: int) -> void:
	if day == 2:
		_diary.write(1, DIARY_1)


func _begin_sleep() -> void:
	_sleep_fade.visible = true
	_sleep_fade.modulate.a = 0.0
	_player.set_physics_process(false)         # the keeper sleeps: no walking during the fade
	var tw := create_tween()
	tw.tween_property(_sleep_fade, "modulate.a", 1.0, 1.4)
	tw.tween_delay(1.2)
	tw.tween_callback(func() -> void:
		_day.wake_next_day()
		_player.set_physics_process(true)
		_player.velocity = Vector3.ZERO
		_build_tasks()
		var tw2 := create_tween()
		tw2.tween_property(_sleep_fade, "modulate.a", 0.0, 1.0)
		tw2.tween_callback(func() -> void: _sleep_fade.visible = false))


# --- per frame ---------------------------------------------------------------

func _process(delta: float) -> void:
	_player.move_input = _controls.move_vector
	# The hand lantern is lit at night and below ground (the store has no light of its own).
	var rel := _player.global_position - _lighthouse.position
	var underground := Vector2(rel.x, rel.z).length() < 16.0 and rel.y < -1.2
	var want_lantern := _time == "night" or underground
	_weather.underground = underground
	var indoors := underground or _lighthouse.is_indoors(_player.global_position)
	if indoors != _indoors:
		_indoors = indoors
		_post_mat.set_shader_parameter("rain", 0.0 if indoors else float(Atmosphere.PRESETS[_time].get("rain", 0.0)))
	if want_lantern != _player.lantern_on():
		_player.set_lantern(want_lantern)
	_island.update_sky(_player.camera.global_position, _lighthouse.lantern_world())

	if not (_boat and not _boat.done):
		var t := _player.target()
		_controls.can_interact = t != null
		_hud.set_prompt(str(t.get("prompt")) if t else "")
	# The last safe spot is only ever on the walk, the cliff-top or under a roof: never a slope or a rock in the cove,
	# where you could be put back somewhere you cannot climb out of.
	var pos := _player.global_position
	if _player.is_on_floor() and (_indoors or _island.on_walk(pos) or pos.y > _island.top_height() - 1.5):
		_safe = _player.position
	if _player.position.y < Island.SEA_Y + 0.1:      # in the sea: back to the last safe spot
		_player.position = _safe
		_player.velocity = Vector3.ZERO

	_steps(delta, indoors)
	_hud.set_objective(_objective_text())


## Footsteps: gravel outside, wood inside, at a walking cadence.
func _steps(delta: float, indoors: bool) -> void:
	if _player.move_input.length() < 0.1 or not _player.is_on_floor():
		_step_t = 0.0
		return
	_step_t += delta
	if _step_t < 0.52:
		return
	_step_t = 0.0
	var name := "step_wood1" if indoors else "step_gravel1"
	if indoors and randf() < 0.4:
		name = "step_wood2"
	if not indoors and randf() < 0.6:
		name = "step_gravel%d" % (randi_range(2, 3))
	Audio.play_at(name, _player.global_position, -10.0, 8.0)

func _objective_text() -> String:
	if _day.objectives.is_empty():
		return "Day %d · the routine is done" % _day.day
	return "Day %d · %s" % [_day.day, _day.objectives[0].title]
