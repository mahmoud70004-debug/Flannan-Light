class_name DayManager
extends Node
## The keeper's calendar: the phase of the day (the boat opening, the morning
## routine, sleep), the current objectives, and the sleep that ends a day. The
## world drives the fades and timing; this owns the state.

signal phase_changed(phase: String)
signal day_changed(day: int)

var day := 1
var phase := "opening"           ## "opening" | "morning" | "sleep"
var objectives: Array = []       ## of Task, still to do
var _sleeping := false


## All of the day's tasks, wired to this manager.
func setup(tasks: Array) -> void:
	for t in tasks:
		if t is Task:
			(t as Task).completed.connect(_on_task_done)
	set_objectives(tasks)


func set_objectives(tasks: Array) -> void:
	objectives = tasks


func _on_task_done() -> void:
	var t := sender as Task
	if t == null:
		return
	objectives.erase(t)
	if objectives.is_empty() and phase == "morning" and not _sleeping:
		start_sleep()


## The routine begins (after the boat opening).
func start_morning() -> void:
	phase = "morning"
	phase_changed.emit(phase)


## The day is done: the world fades out, then calls wake_next_day().
func start_sleep() -> void:
	if _sleeping:
		return
	_sleeping = true
	phase = "sleep"
	phase_changed.emit(phase)
	if not Audio.muted:
		Audio.play("bed", -6.0)

func wake_next_day() -> void:
	day += 1
	_sleeping = false
	phase = "morning"
	day_changed.emit(day)
	phase_changed.emit(phase)


func objective_text() -> String:
	if objectives.is_empty():
		return ""
	return str(objectives[0].get("title")) if objectives[0] is Object else ""
