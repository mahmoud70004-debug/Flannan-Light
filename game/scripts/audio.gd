class_name Audio
## Sound lookup shared by everything that makes noise. Tests set `muted` so nothing is played
## (the headless audio driver never releases playbacks, which makes the engine complain at exit).

const LOOPS := ["sea", "wind", "rain", "crackle", "gull_loop"]

static var muted := false
static var _cache := {}


## The stream called `name` from res://assets/audio (without extension), or null.
static func stream(name: String) -> AudioStream:
	if _cache.has(name):
		return _cache[name]
	var path := "res://assets/audio/%s.ogg" % name
	var s: AudioStream = null
	if ResourceLoader.exists(path):
		s = load(path)
		if s is AudioStreamOggVorbis:
			(s as AudioStreamOggVorbis).loop = name in LOOPS
	_cache[name] = s
	return s


static func length(name: String) -> float:
	var s := stream(name)
	return s.get_length() if s else 0.0


## Loads every sound now (call it behind a black screen): the first play of a sound otherwise stalls a frame.
static func warm() -> void:
	var dir := DirAccess.open("res://assets/audio")
	if dir == null:
		return
	for f in dir.get_files():
		var n := f
		if n.ends_with(".import"):
			n = n.trim_suffix(".import")
		if n.ends_with(".ogg"):
			stream(n.trim_suffix(".ogg"))


## The OldFilm autoload node, resolved by path at runtime. Autoload identifiers
## (a bare `OldFilm`) are not registered while a --script headless run compiles
## scripts, so anything reachable from such a run must look the node up instead.
static func old_film() -> Node:
	var tree := Engine.get_main_loop()
	if tree is SceneTree:
		return (tree as SceneTree).root.get_node_or_null("OldFilm")
	return null


## The Sfx autoload node, resolved by path at runtime (see old_film()).
static func sfx() -> Node:
	var tree := Engine.get_main_loop()
	if tree is SceneTree:
		return (tree as SceneTree).root.get_node_or_null("Sfx")
	return null


## The name of the old-film bus. The Film bus is created by the OldFilm autoload;
## given here as a literal so scripts need not name the OldFilm autoload (a bare
## `OldFilm` identifier is not registered while a --script run compiles).
static func film_bus() -> StringName:
	return &"Film"


## Route a player to the old-film bus. No-op if the OldFilm autoload is absent
## (a --script headless run compiles scripts before autoloads register).
static func route(p: Node) -> void:
	var of := old_film()
	if of != null and of.has_method("route"):
		of.call("route", p)


## Play a one-shot through Sfx. Returns the player, or null if Sfx is absent.
static func play(sound: String, volume_db := 0.0):
	var s := sfx()
	if s != null and s.has_method("play"):
		return s.call("play", sound, volume_db)
	return null


## A looping sound through Sfx. Returns the player, or null if Sfx is absent.
static func loop(sound: String, volume_db := 0.0):
	var s := sfx()
	if s != null and s.has_method("loop"):
		return s.call("loop", sound, volume_db)
	return null


## Stop a sound playing through Sfx.
static func stop(p: Node) -> void:
	var s := sfx()
	if s != null and s.has_method("stop"):
		s.call("stop", p)


## A positional one-shot through Sfx. Returns the player, or null if absent.
static func play_at(sound: String, pos: Vector3, volume_db := 0.0, max_dist := 14.0, unit := 2.5):
	var s := sfx()
	if s != null and s.has_method("play_at"):
		return s.call("play_at", sound, pos, volume_db, max_dist, unit)
	return null


## Point the Sfx autoload at the world node (for positional sounds).
static func set_world(node: Node) -> void:
	var s := sfx()
	if s != null:
		s.set("world", node)
