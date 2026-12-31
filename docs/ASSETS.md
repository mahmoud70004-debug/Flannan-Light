# Where the looks come from

Everything borrowed is from [Poly Haven](https://polyhaven.com), released under CC0: no attribution is required, it is given here all the same.
Nothing goes into the game as it was downloaded. It is taken to one grey scale, one spread of tone and one size of grain, and the blue and the amber are laid over all of it by the post pass. That is what makes a scanned bucket and a carved lens look like things on the same island.

## Surfaces

`tools/surfaces/make.py <folder of 1k maps> public/assets/textures/ground`, one file each: red and green are slope, blue is tone.

seaworn_sandstone_brick, stone_brick_wall_001, monastery_stone_floor, weathered_planks, white_rough_plaster, rusty_metal_04, hessian_230, rough_linen, poly_wool_herringbone, rough_wood, rust_coarse_01, rock_boulder_dry, rock_face_03, withered_grass

## Things

`tools/props/bring.py <folder of glTF models> public/assets`, cut down and put on one sheet (`props.glb`, `props.webp`).

Lantern_01, bench_vice_01, book_encyclopedia_set_01, boulder_01, brass_candleholders, brass_pot_01, cross_pein_hammer, dead_tree_trunk, fancy_picture_frame_01, fishermans_hat, folding_wooden_stool, jug_01, mantel_clock_01, metal_jug, metal_toolbox, namaqualand_stones_01, oil_tin, old_bed_frame, painted_wooden_chair_01, painted_wooden_nightstand, picke_dirty_01, pipe_wrench, rock_07, rock_09, rock_moss_set_01, rock_moss_set_02, rubber_boots, rusted_spade_01, seadogs_compass, small_oil_can_01, small_wooden_table_01, stone_01, tea_set_01, vintage_binocular, vintage_wooden_drawer_01, wicker_basket_01, wine_barrel_01, wooden_barrels_01, wooden_bookshelf_worn, wooden_broom, wooden_bucket_01, wooden_crate_01, wooden_crate_02, wooden_ladder, wooden_stool_01, wooden_table_02

(What was fetched for choosing from; `bring.py` names the ones that are used.)

## Carved for the game

`tools/rooms/build.py public/assets/models` writes `rooms.glb`, and `src/game/fence.ts` with it: the lamp room, the lens, the clockwork, the bedroom, the mat and rope of the ground floor, and outside the dry wall, slabs, slates, peats, boat, washing, flagstaff, creels and anchor; and over the rest of the island the stones of the chapel, the two bothies, the cairn, beds of gneiss, burrows, thrift and bones. Each dry wall is made twice, `yard4` and `yard4far`: the second has no worn edges and is drawn from a few metres on, where they are smaller than a point of the picture. `RAYS=24` is what the published file was made with, for the shading of the corners.

## What the island is taken from

Eilean Mor itself, 17.5 hectares of grass on gneiss: the [chapel and the bothies of the Clan MacPhail](https://canmore.org.uk/site/3973) ([survey](https://canmore.org.uk/event/978225)), the [rock and its pale veins](https://www.cambridge.org/core/journals/geological-magazine/article/notes-on-the-geology-of-sula-sgeir-and-the-flannan-islands/EB7863D8AFAB11BAC098AC76B3C420C0), the [burrows and the birds](https://www.nature.scot/sites/default/files/site-special-scientific-interest/642/site-management-statement.pdf). Distances are drawn in: the game's island is smaller than the true one.

## What is drawn, and when

`src/game/thrift.ts` holds the means: rooms nobody can see into are left out, the island is looked for only behind windows and open doors, and land, sea and sky are drawn last so that nothing is painted and then painted over. `src/game/sunShadow.ts` draws the sun's shadow again only when something has moved. New things outdoors go through `Grounds`, which sets them down in squares.
