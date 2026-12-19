// Works out what the printer is doing right now, from Klipper's status.
// The slicer does not report layer numbers here, so the first layer is recognised by nozzle height.
class Context {
  constructor() {
    this.low = null;
    this.done = null;
    this.busy = 0;
    this.file = null;
    this.name = null;
  }
  update(s, now, o = {}) {
    return (this.name = this._get(s, now, o));
  }
  _get(s, now, { flh = 0.25, swap = true, finished = 20 } = {}) {
    const p = s.print_stats || {},
      afc = s.AFC || {},
      st = p.state,
      hook = (s.webhooks || {}).state;
    if (hook && hook != 'ready') return hook == 'startup' ? this.name || 'idle' : 'problem';
    if (afc.error_state) return 'problem';
    const moving =
      afc.current_state && !['Idle', 'Initialized', 'Error'].includes(afc.current_state);
    if (moving) this.busy = now;
    const changing = moving || (this.busy && now - this.busy < 8000);
    // Paused too: AFC pauses the print by itself while it moves on to the next spool.
    if (st == 'paused') return changing && swap ? 'filament' : 'paused';
    if (st == 'printing') {
      this.done = null;
      if (p.filename != this.file || !p.print_duration) {
        this.file = p.filename;
        this.low = null;
      }
      if (changing && swap) return 'filament';
      if (!p.print_duration) return 'heating';
      const z = ((s.gcode_move || {}).gcode_position || [])[2],
        prog = (s.virtual_sdcard || {}).progress || 0;
      if (z != null && z <= flh + 0.05) this.low = now;
      if (this.low != null) return now - this.low < 30000 ? 'first_layer' : 'printing';
      return prog > 0.02 || p.print_duration > 600 ? 'printing' : 'heating';
    }
    this.file = null;
    if (changing) return 'filament';
    if (st == 'complete') {
      if (this.done == null) this.done = now;
      if (now - this.done < finished * 60000) return 'finished';
    } else this.done = null;
    const hot = Object.keys(s).some(h => /^(extruder\d*|heater_bed)$/.test(h) && s[h].target > 0);
    return hot ? 'heating' : 'idle';
  }
}
if (typeof module != 'undefined') module.exports = Context;
