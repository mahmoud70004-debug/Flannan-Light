class_name CylinderTutorial
extends Task
## The phonograph: Martin's recorded instructions. This is the tutorial.

const TEXT := "Keeper's Instructions. Recorded at the Northern Lighthouse Board station, November, nineteen hundred."

var _playing := false


func setup(controls: TouchControls) -> void:
	kind = "confirm"
	prompt = "Listen to the cylinder"
	title = "Listen to the cylinder"
	sfx = "cylinder_mech"
	super.setup(controls)


func _ready() -> void:
	super._ready()


func interact() -> void:
	if _playing:
		return
	_playing = true
	complete()


func _on_done() -> void:
	complete()
