extends Node
## Old-film audio character on everything: the signal is band-limited and slightly
## gritty, with a surface-noise crackle underneath — like an aged cartoon soundtrack.
## Applied through the bus chain: every sound plays on the "Film" bus (a low-pass
## takes the top end off), and the master bus adds a whisper of distortion. A
## crackle loop sits on the master at low level.

const FILM_BUS := &"Film"
const CRACKLE := "crackle"

var _crackle: AudioStreamPlayer


func _ready() -> void:
	_apply()


func _apply() -> void:
	var film: int = AudioServer.get_bus_index(FILM_BUS)
	if film == -1:
		AudioServer.add_bus()
		film = AudioServer.bus_count - 1
		AudioServer.set_bus_name(film, FILM_BUS)
	# The old-film character: band-limit the top end on the Film bus, then add a
	# whisper of distortion on the master. Replace any saved effects so the chain
	# is exactly this, whatever the saved bus layout held.
	for e in range(AudioServer.get_bus_effect_count(film)):
		AudioServer.remove_bus_effect(film, 0)
	var lp := AudioEffectLowPassFilter.new()
	lp.cutoff_hz = 3800.0
	lp.resonance = 0.7
	AudioServer.add_bus_effect(film, lp)

	var master: int = AudioServer.get_bus_index(&"Master")
	for e in range(AudioServer.get_bus_effect_count(master)):
		AudioServer.remove_bus_effect(master, 0)
	var dist := AudioEffectDistortion.new()
	dist.drive = 0.05
	AudioServer.add_bus_effect(master, dist)

	if _crackle == null:
		_crackle = AudioStreamPlayer.new()
		_crackle.stream = Audio.stream(CRACKLE)
		_crackle.bus = &"Master"
		_crackle.volume_db = -26.0
		_crackle.finished.connect(_crackle.play)
		add_child(_crackle)
	_crackle.play()


## Route a player to the filtered chain. Call once per player at setup.
static func route(p: Node) -> void:
	if p is AudioStreamPlayer:
		(p as AudioStreamPlayer).bus = FILM_BUS
	elif p is AudioStreamPlayer3D:
		(p as AudioStreamPlayer3D).bus = FILM_BUS
