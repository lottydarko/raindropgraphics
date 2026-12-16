# RAINDROPS IN THE NIGHT — Production Blueprint

- **Tempo**: 99 BPM
- **Master Duration**: 227.83s
- **Scenes**: 27 interactive Three.js rooms
- **Formats**: 720p (960x720), 1080p 4:3 (1440x1080), 1080p 16:9 (1920x1080), 4K (3840x2160), 8K (7680x4320)

## Realism Architecture & Inspector Rules
- Zero purple/pink/magenta/violet lights, fog, skyboxes, or flat slabs anywhere.
- Scene 24 (`Raindrops Intro`) runs ONE continuous 7-car `MetroExpressTrain` (`-Z` travel) inside its own extended enclosed dark & dimly lit subway tunnel with scattered light seeping through fast cracks and an angled side-mounted action shot, renders `lottydarko`, `DIRECTED BY JOLAADE ADELEYE`, and `RAINDROPS IN THE NIGHT` in `"Graduate"` red basketball scoreboard LEDs, and enters a dark brick apartment window before transitioning into the Eye Room.
- Scene 25 (`Dirt Bikes`) pairs grounded riders/bikes, textured wet dark asphalt, PBR bump maps, and upright skyline/buildings.
- Scene 26 (`EMPIRE 3D`) renders `empire-logo-3d.glb` (or contour-traced `empire-logo-mask-2048.png` / `empire-logo-alpha-2048.png`) with uncropped 4:3 framing and full smooth 360-degree 3D rotation in `#000000` black studio lighting.
- Scene 27 (`Take The Stairs`) climbs a 28-step dark concrete & steel stairwell (`0..12s`) at smooth velocity and exits onto a rooftop portico framing the uncropped `TAKE THE STAIRS` `"Graduate"` basketball scoreboard LED marquee (`12..24s`).
- Live `RAINDROPS — REALISM CHECKER` (`Key C`, on load, scene change, asset update) inspects `CLIP`, `CROP`, `UPRIGHT`, `ONE TRAIN`, `ASSETS`, `REALISM FLOOR`, and `GROUNDING` via live `THREE.Box3` scene graph bounds.

## Scene Directory (1–27)
1. Eye Room
2. Possessed Levitation
3. Clone Room
4. Autopsy
5. Funeral
6. Tube Row
7. Scientist Testing
8. Lineup
9. Flood
10. Church
11. Lecture
12. Glass Box
13. Baptism
14. Phone
15. Speaker Room
16. Door
17. White Computer Room
18. Conveyor Belt
19. Vending Machine
20. Elevator
21. Dollhouse
22. Commercial
23. Hot Lotty Near You
24. Raindrops Intro
25. Dirt Bikes
26. EMPIRE 3D
27. Take The Stairs
