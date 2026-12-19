#!/usr/bin/env python3
"""Copy the OrcaSlicer icons that the browser Prepare screen uses into img/orca/.

Usage: python3 tools/copy_orca_icons.py <OrcaSlicer source folder>

OrcaSlicer dark mode does not use other files for most icons: it changes some colors in the SVG
when it loads it (src/slic3r/GUI/BitmapCache.cpp, load_svg). This script makes the same color
changes, so the icons look like OrcaSlicer in dark mode. Icons that have a "_dark" file use that file.
Icons are AGPL-3.0 (OrcaSlicer).
"""
import os
import sys

# Same replacements as BitmapCache::load_svg with dark_mode = true (OrcaSlicer v2.5.4)
DARK = [
    ('"#0x00AE42"', '"#009688"'),
    ('"#262E30"', '"#EFEFF0"'),
    ('"#323A3D"', '"#B3B3B5"'),
    ('"#808080"', '"#818183"'),
    ('"#CECECE"', '"#54545B"'),
    ('"#6B6B6B"', '"#818182"'),
    ('"#909090"', '"#FFFFFF"'),
    ('"#00FF00"', '"#FF0000"'),
    ('"#009688"', '"#00675b"'),
    ('"#F1F1F1"', '"#36363B"'),
    ('#DBDBDB', '#4A4A51'),
    ('#F0F0F1', '#333337'),
    ('#262E30', '#EFEFF0'),
]

# icon name in OrcaSlicer -> how it is loaded ('dark' = file <name>_dark.svg, 'dm' = color change, 'raw' = as is)
ICONS = {
    # top bar (BBLTopbar.cpp)
    'topbar_file': 'raw', 'topbar_dropdown': 'raw', 'topbar_save': 'raw', 'topbar_undo': 'raw',
    'topbar_undo_inactive': 'raw', 'topbar_redo': 'raw', 'topbar_redo_inactive': 'raw',
    'calib_sf': 'raw', 'calib_sf_inactive': 'raw',
    # tabs (MainFrame.cpp)
    'tab_home_active': 'raw', 'tab_3d_active': 'raw', 'tab_preview_active': 'raw',
    'tab_monitor_active': 'raw', 'tab_auxiliary_active': 'raw', 'tab_calibration_active': 'raw',
    'sidebutton_dropdown': 'raw',
    # menus (MainFrame.cpp, "menu_*")
    'menu_open': 'dm', 'menu_save': 'dm', 'menu_publish': 'dm', 'menu_import': 'dm', 'menu_export_stl': 'dm',
    'menu_export_sliced_file': 'dm', 'menu_export_gcode': 'dm', 'menu_export_toolpaths': 'dm',
    'menu_export_config': 'dm', 'menu_exit': 'dm', 'menu_undo': 'dm', 'menu_redo': 'dm', 'menu_cut': 'dm',
    'menu_copy': 'dm', 'menu_paste': 'dm', 'menu_delete': 'dm', 'menu_remove': 'dm',
    # plate tool bar (GLCanvas3D::_init_main_toolbar, GLGizmosManager)
    'toolbar_open': 'dark', 'toolbar_add_plate': 'dark', 'toolbar_orient': 'dark', 'toolbar_arrange': 'dark',
    'instance_add': 'dark', 'instance_remove': 'dark', 'split_objects': 'dark', 'split_parts': 'dark',
    'toolbar_variable_layer_height': 'dark', 'toolbar_move': 'dark', 'toolbar_rotate': 'dark',
    'toolbar_scale': 'dark', 'toolbar_flatten': 'dark', 'toolbar_cut': 'dark', 'toolbar_meshboolean': 'dark',
    'toolbar_support': 'dark', 'toolbar_seam': 'dark', 'toolbar_fuzzy_skin_paint': 'dark',
    'mmu_segmentation': 'dark', 'toolbar_text': 'dark', 'toolbar_measure': 'dark', 'toolbar_assembly': 'dark',
    'toolbar_brimears': 'dark',
    # plate icons on the bed (PartPlate.cpp)
    'plate_close': 'dark', 'plate_arrange': 'dark', 'plate_orient': 'dark', 'plate_locked': 'dark',
    'plate_unlocked': 'dark', 'plate_settings': 'dark', 'plate_name_edit': 'dark',
    'plate_close_hover': 'dark', 'plate_arrange_hover': 'dark', 'plate_orient_hover': 'dark',
    'plate_locked_hover': 'dark', 'plate_unlocked_hover': 'dark', 'plate_settings_hover': 'dark',
    'plate_name_edit_hover': 'dark',
    # sidebar (Plater.cpp, ParamsPanel.cpp, GUI_ObjectList.cpp)
    'printer': 'dm', 'monitor_signal_strong': 'dm', 'settings': 'dm', 'edit': 'dm', 'filament': 'dm',
    'add_filament': 'dm', 'delete_filament': 'dm', 'process': 'dm', 'advanced': 'dm', 'compare': 'dm',
    'table': 'dm', 'search': 'dm', 'menu_filament': 'dm', 'cog': 'dm', 'check_on': 'raw', 'check_off': 'dm',
    'check_off_focused': 'dm', 'tips_arrow': 'dm', 'toggle_on': 'dm', 'toggle_off': 'dm',
    'undo': 'dm', 'lock_normal': 'dm',
}


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    src = os.path.join(sys.argv[1], 'resources', 'images')
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'img', 'orca')
    os.makedirs(out, exist_ok=True)
    missing = []
    for name, how in ICONS.items():
        f = os.path.join(src, name + ('_dark' if how == 'dark' else '') + '.svg')
        if not os.path.exists(f):
            f = os.path.join(src, name + '.svg')
        if not os.path.exists(f):
            missing.append(name)
            continue
        with open(f, encoding='utf-8') as fh:
            svg = fh.read()
        if how == 'dm':
            for a, b in DARK:
                svg = svg.replace(a, b)
        with open(os.path.join(out, name + '.svg'), 'w', encoding='utf-8') as fh:
            fh.write(svg)
    print(f'{len(ICONS) - len(missing)} icons copied to img/orca')
    if missing:
        print('not found:', ', '.join(missing))


if __name__ == '__main__':
    main()
