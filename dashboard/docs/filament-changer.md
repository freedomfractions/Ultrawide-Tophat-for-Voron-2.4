# Filament changer

The AFC card works with the [AFC add-on](https://github.com/ArmoredTurtle/AFC-Klipper-Add-On), as used by the Box Turtle. It has been tested with one Box Turtle with four lanes. Two units have only been tried in the demo. Other filament changers have no card yet.

## A lane

![A print with AFC](images/printing.png)

Each lane shows its name, its tool (T0, T1 and so on), its material and how much is left.

| You see | It means |
|---|---|
| White border, **In tool** | This lane is in the toolhead |
| Blinking border, **Moving** | AFC is loading or unloading it |
| **Low**, orange weight | Less left than `low_spool` |
| Striped bar, **No weight** | Nobody told AFC how much is on the spool |
| Dashed, **Empty** | No filament in the lane |
| **then lane 3** | Lane 3 takes over when this one runs out |

Tap a lane to pick it. **Load** and **Eject** are for the lane you picked. **Unload** is always for the lane in the toolhead.

## Lanes and tools

A **lane** is where the spool sits. A **tool** is what the print file asks for, like T3. Usually T0 is lane 1 and so on, but AFC can give any tool to any lane.

A tool in **bold white** is not on its usual lane. The buttons always act on the lane, whatever its tool is.

## Spool weights

The weights come from Spoolman, through AFC. Without Spoolman you can set them in AFC. If Spoolman can't be reached, the card says **Spoolman offline**.

```ini
[afc]
full_spool: 1000
low_spool: 150
```

## When a spool runs out

In AFC, a lane can have a *runout lane*: the one that takes over. The card then says which, and the filament path draws an arrow.

**Orange means: look at this one.** The next spool is empty, or has another material or color.

To change it, pick the lane and tap **∞** (AFC and Mainsail call it *infinite spool*). The button names the lane that takes over. Without a name, the print pauses when the lane runs out. It works while printing too, but not during a filament change. AFC remembers it through a restart, and keeps it when you put another spool in the lane, so look at it after a colour change.

The same with AFC's own command, in the Mainsail console (`RUNOUT=NONE` pauses the print):

```
SET_RUNOUT LANE=lane4 RUNOUT=lane3
```

After a rollover, AFC swaps the tools of the two lanes, and it stays that way. The card shows it. To go back to normal and keep your runout lanes:

```
AFC_RESET_MAPPING RUNOUT=no
```

Don't do this during a print.

## The filament path

![The filament path](images/filament-path.png)

When the AFC card is wide enough (1040 pixels), it shows the way of the filament: each lane's two switches, the hub, the buffer, and the switches at the toolhead.

- A green check means: filament here.
- The filament is drawn where a switch has seen it.
- Between two switches its tip is worked out from AFC's own lengths and speeds: `afc_bowden_length` from the hub to the toolhead, `hub_clear_move_dis` between the hub and the lane's parking place, and `tool_stn` down to the nozzle. It waits just before the next switch until that one agrees. After a new calibration, the next load is right by itself.
- Moving dashes mean it is on its way, but the screen can't tell how far. That is normal if AFC's length isn't calibrated (it still has the 900 or 1725 from AFC's example files).
- "Taking longer than expected" means it should have arrived by now. Check for a jam, or a length that is wrong.

### When something goes wrong

![A load that stopped halfway](images/fault-halfway.png)

After an error the path stays as it was, with the best guess of where the filament is. The guess is also in the red message when the path isn't open. It is worked out from time and speed, so if the filament slipped, it is less far along than the screen says.

| The screen says | What it means |
| --- | --- |
| Stopped on its way in, or back | AFC stopped in the middle of the move. The yellow line is about where the tip is, and the text says how far past the hub |
| Didn't reach the toolhead | AFC fed the whole length, but the toolhead switch never saw it. It jammed or slipped, or that switch isn't working |
| Didn't clear the hub | AFC pulled back the whole length, but the hub still sees filament. It is stuck, a piece broke off, or that switch is stuck |
| Stopped at the extruder | It reached the first toolhead switch but not the second one |
| Toolhead In still sees filament | AFC gave up unloading. The text says how far it has already pulled. If the filament did move, a piece broke off or the switch is stuck |
| Toolhead In sees filament, and the hub doesn't | Nothing is loaded, so it is a piece left behind or a stuck switch. It gets an orange `!`. Clear it first: AFC stops a load early when that switch is already on |

The guess goes away when the filament is moved or a new load starts. It survives a restart of Klipper, but not of the screen.
- While the extruder turns, the filament moves at its real speed, with the flow in mm³/s.

It comes up by itself when a lane loads or unloads, also during a print. To only have that outside of prints:

```ini
[dashboard]
layout_during_toolchange: no
```

To see it at any other time, tap the arrows in the card's title.

## The buffer

The path needs two switches from the buffer. They are found by themselves if Klipper calls them `<buffer>_compressed` and `<buffer>_expanded`. If yours have other names:

```ini
[afc]
buffer_name: TurtleNeck
buffer_full_sensor: filament_switch_sensor my_full_switch
buffer_empty_sensor: filament_switch_sensor my_empty_switch
```

## Your own load and unload macros

```ini
[afc]
load: MY_LOAD LANE={lane}
unload: MY_UNLOAD
eject: none
```

`none` removes the button. These are locked during a print.

## More lanes, or more than one unit

![Two AFC units](images/two-afc-units.png)

The filament path has room for four lanes per unit.

- **Several units of up to four lanes each:** the path shows one unit at a time, the one with the lane you picked. **Next unit** switches to the next one.
- **A unit with more than four lanes:** there is no filament path. The card shows the lanes as buttons, or as a list when there are more than five, and Load, Unload and Eject work the same.
