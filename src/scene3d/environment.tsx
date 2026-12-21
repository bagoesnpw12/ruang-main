import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ARCADES, BALCONY, BALCONY_DOOR, BALCONY_TABLE, BATHROOM, BEANBAGS, CARROM, CLASSROOMS, COFFEE_TABLE, ENTRANCE_X, FLAG, FLOOR_HEIGHT, type Floor as FloorNumber, GAME_DOOR, GAME_ROOM, GAME_TV, HAMMOCK, LESEHAN_TABLE, LOUNGE_PARTITION_END_Z, MEETING_TABLE, PARTITION_X, PING_PONG, SOFA, STAIRS, STALL_ROTATION, type OfficeLayout, TV, type Vec3 } from '../office3d-layout.ts'
import { AcOutdoorUnit, AirConditioner, ArcadeCabinet, Armchair, BathroomFittings, Beanbag, Bed, Bookshelf, CarromTable, ClothesLine, CoffeeTable, FlagPole, FloorCushion, Fridge, GalonDispenser, Gerobak, Hammock, KopiSepeda, LowTable, MeetingTable, Nightstand, OfficeLight, PantryCounter, PingPongTable, Plant, Railing, RattanChair, RBox, SideTable, Sofa, Staircase, StreetLamp, StringLights, Television, Tree, Vendor, WallClock, Wardrobe } from './props.tsx'
import { asphalt, carpet, grass, pavingStones, tileFloor, woodFloor } from './textures.ts'

// The building (floors, walls, windows, furniture) and its surroundings (yard, sidewalk,
// street food, the flag and the road). In the evening (dark theme) the lamps come on. Walls facing the camera are kept low, like a
// cut-away dollhouse, so the inside stays visible from any angle the controls allow.

const WALL = '#efe6d6'
const WALL_TOP = '#d9cdb8'
const WALL_HEIGHT = 2.6
const THICK = 0.25

function Floor({ position, size, map, color = '#ffffff', roughness = 0.8 }: { position: Vec3; size: [number, number]; map?: ReturnType<typeof woodFloor>; color?: string; roughness?: number }) {
  return <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
    <planeGeometry args={size}/>
    <meshStandardMaterial map={map} color={color} roughness={roughness}/>
  </mesh>
}

function Wall({ from, to, height = WALL_HEIGHT }: { from: [number, number]; to: [number, number]; height?: number }) {
  const [x1, z1] = from
  const [x2, z2] = to
  const length = Math.hypot(x2 - x1, z2 - z1)
  const angle = Math.atan2(z2 - z1, x2 - x1)
  return <group position={[(x1 + x2) / 2, 0, (z1 + z2) / 2]} rotation={[0, -angle, 0]}>
    <RBox position={[0, height / 2, 0]} size={[length + THICK, height, THICK]} radius={0.02} color={WALL} roughness={0.9}/>
    <RBox position={[0, height + 0.02, 0]} size={[length + THICK + 0.02, 0.05, THICK + 0.04]} radius={0.01} color={WALL_TOP}/>
  </group>
}

function Window({ position, width = 1.8, night }: { position: Vec3; width?: number; night: boolean }) {
  return <group position={position}>
    <RBox position={[0, 0, 0]} size={[width + 0.12, 1.22, 0.12]} radius={0.02} color="#5a4636"/>
    <mesh position={[0, 0, 0.065]}><planeGeometry args={[width, 1.1]}/><meshStandardMaterial color={night ? '#2d3f5c' : '#9fd3ea'} emissive={night ? '#1c2c4a' : '#6fb6d6'} emissiveIntensity={0.35} roughness={0.05} metalness={0.2}/></mesh>
    <RBox position={[0, 0, 0.08]} size={[0.05, 1.1, 0.03]} radius={0.01} color="#5a4636"/>
  </group>
}

/** A glass pane along x = const, from `bottom` up to near the top of the walls. */
function Glass({ x, fromZ, toZ, bottom }: { x: number; fromZ: number; toZ: number; bottom: number }) {
  const top = WALL_HEIGHT - 0.2
  return <RBox position={[x, (bottom + top) / 2, (fromZ + toZ) / 2]} size={[0.05, top - bottom, Math.abs(toZ - fromZ)]} radius={0.01} color="#cfe8ee" opacity={0.25} roughness={0.05} shadow={false}/>
}

/** The game room wing: ping-pong, arcade machines, a console corner and a karambol board. */
function GameRoom({ night }: { night: boolean }) {
  const { minX, maxX, minZ, maxZ } = GAME_ROOM
  const floor = useMemo(() => carpet('#3b4170', [3, 3]), [])
  return <group>
    <Floor position={[(minX + maxX) / 2, 0.006, (minZ + maxZ) / 2]} size={[maxX - minX, maxZ - minZ]} map={floor} roughness={0.9}/>
    <Wall from={[minX, minZ]} to={[maxX, minZ]}/>
    <Wall from={[maxX, minZ]} to={[maxX, maxZ]}/>
    <Wall from={[minX, maxZ]} to={[maxX, maxZ]} height={0.55}/>
    <group rotation={[0, -Math.PI / 2, 0]} position={[maxX - 0.14, 1.55, -2.2]}><Window position={[0, 0, 0]} width={1.6} night={night}/></group>
    <PingPongTable position={PING_PONG}/>
    {ARCADES.map((position, index) => <ArcadeCabinet key={index} position={position} color={index === 0 ? '#c62828' : '#1d4ed8'}/>)}
    <RBox position={[GAME_TV[0], 0.25, GAME_TV[2] + 0.2]} size={[1.8, 0.5, 0.4]} radius={0.03} color="#1f2328"/>
    <RBox position={[GAME_TV[0] - 0.3, 0.55, GAME_TV[2] + 0.2]} size={[0.36, 0.08, 0.26]} radius={0.02} color="#f2f2f2"/>
    <Television position={[GAME_TV[0], 1.35, GAME_TV[2] + 0.02]}/>
    {BEANBAGS.map((position, index) => <Beanbag key={index} position={position} color={index === 0 ? '#e76f51' : '#2a9d8f'}/>)}
    <CarromTable position={[CARROM[0], 0, CARROM[2] - 0.45]}/>
    <Plant position={[maxX - 0.5, 0, maxZ - 0.5]} size={0.9}/>
    <AirConditioner position={[(minX + maxX) / 2 - 0.6, 2.3, minZ + 0.125]}/>
    {[[PING_PONG[0], 2.4, PING_PONG[2]], [ARCADES[0][0] + 0.5, 2.4, -3.6], [GAME_TV[0], 2.4, -3.6]].map((position) => <OfficeLight key={position.join(',')} position={position as Vec3} night={night}/>)}
  </group>
}

function Building({ night, layout, showMeetingTable = true, stairwell = false, tvTexture, onTvClick }: { night: boolean; layout: OfficeLayout; showMeetingTable?: boolean; stairwell?: boolean; tvTexture?: THREE.Texture | null; onTvClick?: (uvX: number) => void }) {
  const { minX, maxX, minZ, maxZ } = layout.building
  const wood = useMemo(() => woodFloor([4, 4]), [])
  const tiles = useMemo(() => tileFloor([3, 5]), [])
  const rug = useMemo(() => carpet('#5b7c8c', [2, 2]), [])
  const meetingRug = useMemo(() => carpet('#8a4b3c', [2, 2]), [])
  const hole = { minX: STAIRS.highX, maxX: STAIRS.lowX, minZ: STAIRS.z - STAIRS.width / 2 - 0.05, maxZ: STAIRS.z + STAIRS.width / 2 + 0.05 }
  return <group>
    {/* Floors: parquet everywhere (with stairwell opening on upper office), tiles in the pantry, rugs in the lounge and meeting area */}
    {!stairwell ? (
      <Floor position={[(minX + maxX) / 2, 0.005, (minZ + maxZ) / 2]} size={[maxX - minX, maxZ - maxZ + 2 * (maxZ - minZ) - (maxZ - minZ)]} map={wood} roughness={0.55}/>
    ) : (
      <>
        {[[minX, hole.minX, minZ, maxZ], [hole.maxX, maxX, minZ, maxZ], [hole.minX, hole.maxX, minZ, hole.minZ], [hole.minX, hole.maxX, hole.maxZ, maxZ]]
          .map(([x0, x1, z0, z1], i) => <Floor key={i} position={[(x0 + x1) / 2, 0.005, (z0 + z1) / 2]} size={[x1 - x0, z1 - z0]} map={wood} roughness={0.55}/>)}
        <Railing position={[(hole.minX + hole.maxX) / 2, 0, hole.minZ]} length={hole.maxX - hole.minX}/>
      </>
    )}
    <Floor position={[8.35, 0.01, 1.4]} size={[2.3, 5.4]} map={tiles} roughness={0.35}/>
    <Floor position={[4.6, 0.012, -2.9]} size={[4.4, 2.8]} map={rug}/>
    <Floor position={[-5.2, 0.012, 2.2]} size={[3.6, 3]} map={meetingRug}/>
    {/* Full-height back and left walls, low walls towards the camera */}
    <Wall from={[minX, minZ]} to={[maxX, minZ]}/>
    <Wall from={[minX, minZ]} to={[minX, maxZ]}/>
    {/* Right wall: the lounge side opens into the game room through a door, glass above */}
    <Wall from={[maxX, minZ]} to={[maxX, GAME_DOOR.fromZ]} height={1.1}/>
    <Wall from={[maxX, GAME_DOOR.toZ]} to={[maxX, maxZ]} height={1.1}/>
    <Glass x={maxX} fromZ={minZ} toZ={GAME_DOOR.fromZ} bottom={1.1}/>
    <Glass x={maxX} fromZ={GAME_DOOR.toZ} toZ={GAME_ROOM.maxZ} bottom={1.1}/>
    {/* Glass partition that makes the lounge its own room */}
    <Wall from={[PARTITION_X, minZ]} to={[PARTITION_X, LOUNGE_PARTITION_END_Z]} height={0.9}/>
    <Glass x={PARTITION_X} fromZ={minZ} toZ={LOUNGE_PARTITION_END_Z} bottom={0.9}/>
    {stairwell ? (
      <Wall from={[minX, maxZ]} to={[maxX, maxZ]} height={0.55}/>
    ) : (
      <>
        <Wall from={[minX, maxZ]} to={[4.9, maxZ]} height={0.55}/>
        <Wall from={[6.7, maxZ]} to={[maxX, maxZ]} height={0.55}/>
      </>
    )}
    {/* Glass-topped half wall around the meeting area and a planter row by the lounge */}
    {showMeetingTable && <>
      <Wall from={[-3.2, 1]} to={[-3.2, maxZ]} height={0.9}/>
      <RBox position={[-3.2, 1.35, 2.6]} size={[0.06, 0.9, 3.2]} radius={0.01} color="#cfe8ee" opacity={0.3} roughness={0.05}/>
    </>}
    {[1.3, 2.3, 3.3].map((z) => <Plant key={z} position={[showMeetingTable ? 0.9 : PARTITION_X, 0, z]} size={0.8}/>)}
    {/* Windows on the back and left walls */}
    {[-7, -3.6, 1.4, 6.6].map((x) => <Window key={x} position={[x, 1.55, minZ + 0.14]} night={night}/>)}
    {[-3, 0.6].map((z) => <group key={z} rotation={[0, Math.PI / 2, 0]} position={[minX + 0.14, 1.55, z]}><Window position={[0, 0, 0]} width={1.6} night={night}/></group>)}
    {/* Workspace */}
    {showMeetingTable && <MeetingTable position={MEETING_TABLE}/>}
    <Bookshelf position={[minX + 0.35, 0, -0.9]} rotation={Math.PI / 2}/>
    <Plant position={[minX + 0.5, 0, -4.6]}/>
    <Plant position={[-0.4, 0, -4.7]} size={0.9}/>
    <WallClock position={[-3.6, 2.35, minZ + 0.14]}/>
    {/* Lounge */}
    <Sofa position={SOFA} rotation={Math.PI}/>
    {/* Armchairs sit exactly behind the lounge seats agents use (LOUNGE_SEATS 2 and 3) */}
    <Armchair position={[2.1, 0, -2.9]} rotation={Math.PI / 2} color="#d9784a"/>
    <Armchair position={[7.1, 0, -2.9]} rotation={-Math.PI / 2} color="#3d7fd6"/>
    <CoffeeTable position={COFFEE_TABLE}/>
    <RBox position={[TV[0], 0.3, TV[2]]} size={[1.8, 0.6, 0.45]} radius={0.03} color="#6b4a32"/>
    <Television position={[TV[0], 1.35, minZ + 0.17]} videoMap={tvTexture} onScreenClick={onTvClick}/>
    <Plant position={[2.1, 0, -4.6]}/>
    {/* Pantry: galon dispenser, fridge and counter */}
    <GalonDispenser position={[maxX - 0.45, 0, -0.4]} rotation={-Math.PI / 2}/>
    <Fridge position={[maxX - 0.5, 0, 0.6]} rotation={-Math.PI / 2}/>
    <PantryCounter position={[maxX - 0.45, 0, 2.6]} rotation={-Math.PI / 2}/>
    {/* Split ACs high on the walls */}
    <AirConditioner position={[-5.3, 2.3, minZ + 0.125]}/>
    <AirConditioner position={[TV[0], 2.3, minZ + 0.125]}/>
    <AirConditioner position={[minX + 0.125, 2.3, 2.6]} rotation={Math.PI / 2}/>
    {/* Office lights: suspended cool-white LED bars */}
    {[...layout.desks.map(([x, , z]): Vec3 => [x, 2.4, z + 0.2]), [MEETING_TABLE[0], 2.3, MEETING_TABLE[2]] as Vec3, [COFFEE_TABLE[0], 2.4, COFFEE_TABLE[2] + 0.4] as Vec3, [8.2, 2.4, 1.2] as Vec3].map((position) => <OfficeLight key={position.join(',')} position={position} night={night}/>)}
    <Stairs/>
    <GameRoom night={night}/>
  </group>
}

function Stairs() {
  return <Staircase position={[STAIRS.lowX, 0, STAIRS.z]} run={STAIRS.highX - STAIRS.lowX} rise={FLOOR_HEIGHT} width={STAIRS.width}/>
}

/** A glass pane along z = const (front walls), from `bottom` to `top`. */
function GlassZ({ z, fromX, toX, bottom, top }: { z: number; fromX: number; toX: number; bottom: number; top: number }) {
  return <RBox position={[(fromX + toX) / 2, (bottom + top) / 2, z]} size={[Math.abs(toX - fromX), top - bottom, 0.05]} radius={0.01} color="#cfe8ee" opacity={0.25} roughness={0.05} shadow={false}/>
}

/**
 * Lantai 1 seen from lantai 2: the building closed up to full height (no cut-away), the game room
 * with its roof and tandon air, and the stairs visible through the stairwell.
 */
function BuildingShell({ night, layout, hasEntrance = true }: { night: boolean; layout: OfficeLayout; hasEntrance?: boolean }) {
  const { minX, maxX, minZ, maxZ } = layout.building
  const g = GAME_ROOM
  return <group>
    <Wall from={[minX, minZ]} to={[maxX, minZ]} height={FLOOR_HEIGHT}/>
    <Wall from={[minX, minZ]} to={[minX, maxZ]} height={FLOOR_HEIGHT}/>
    <Wall from={[maxX, minZ]} to={[maxX, maxZ]} height={FLOOR_HEIGHT}/>
    {hasEntrance ? (
      <>
        <Wall from={[minX, maxZ]} to={[4.9, maxZ]} height={FLOOR_HEIGHT}/>
        <Wall from={[6.7, maxZ]} to={[maxX, maxZ]} height={FLOOR_HEIGHT}/>
        <RBox position={[5.8, 2.55, maxZ]} size={[1.8, 0.5, 0.16]} radius={0.01} color={WALL}/>
      </>
    ) : (
      <>
        <Wall from={[minX, maxZ]} to={[maxX, maxZ]} height={FLOOR_HEIGHT}/>
        <Window position={[ENTRANCE_X, 1.45, maxZ + 0.14]} width={1.6} night={night}/>
        {minX < -10 && [-11.4, -14.0].map((x) => <Window key={x} position={[x, 1.45, maxZ + 0.14]} width={1.6} night={night}/>)}
      </>
    )}
    <RBox position={[ENTRANCE_X, 2.45, maxZ]} size={[1.9, 0.3, 0.3]} radius={0.02} color={WALL_TOP}/>
    {[-7, -3.6, -0.2, 2.6, 8.1].filter((x) => x > minX + 1).map((x) => <Window key={x} position={[x, 1.45, maxZ + 0.14]} night={night}/>)}
    {[-3, 0.6, 3].map((z) => <group key={z} rotation={[0, -Math.PI / 2, 0]} position={[minX - 0.14, 1.45, z]}><Window position={[0, 0, 0]} width={1.6} night={night}/></group>)}
    {/* Game room: full walls and a flat roof with the water tank */}
    <Wall from={[g.minX, g.minZ]} to={[g.maxX, g.minZ]}/>
    <Wall from={[g.maxX, g.minZ]} to={[g.maxX, g.maxZ]}/>
    <Wall from={[g.minX, g.maxZ]} to={[g.maxX, g.maxZ]}/>
    {[11, 13.8].map((x) => <Window key={x} position={[x, 1.45, g.maxZ + 0.14]} width={1.4} night={night}/>)}
    <RBox position={[(g.minX + g.maxX) / 2, WALL_HEIGHT + 0.08, (g.minZ + g.maxZ) / 2]} size={[g.maxX - g.minX + 0.3, 0.16, g.maxZ - g.minZ + 0.3]} radius={0.02} color="#9a9a94" roughness={0.95}/>
    <Stairs/>
  </group>
}

/** Lantai 2: dorm bedroom, lesehan corner, bathroom, and the balcony over the front. */
function UpperFloor({ night, layout, wardrobeOpen = [false, false] }: { night: boolean; layout: OfficeLayout; wardrobeOpen?: [boolean, boolean] }) {
  const { minX, maxX, minZ, maxZ } = layout.building
  const wood = useMemo(() => woodFloor([4, 4]), [])
  const bedroomRug = useMemo(() => carpet('#6d5a8c', [3, 3]), [])
  const lesehanRug = useMemo(() => carpet('#8c3b3b', [2, 2]), [])
  const tiles = useMemo(() => tileFloor([2, 2]), [])
  const balconyTiles = useMemo(() => tileFloor([6, 1]), [])
  // The slab, leaving the stairwell open: [minX, maxX, minZ, maxZ] pieces.
  const hole = { minX: STAIRS.highX, maxX: STAIRS.lowX, minZ: STAIRS.z - STAIRS.width / 2 - 0.05, maxZ: STAIRS.z + STAIRS.width / 2 + 0.05 }
  const slab: [number, number, number, number][] = [
    [minX, maxX, minZ, hole.minZ], [minX, hole.minX, hole.minZ, hole.maxZ], [hole.maxX, maxX, hole.minZ, hole.maxZ], [minX, maxX, hole.maxZ, maxZ],
    [minX, maxX, BALCONY.minZ, BALCONY.maxZ],
  ]
  const blankets = ['#3d7fd6', '#e76f51', '#2a9d8f', '#e9c46a', '#8d5bc1', '#d64545']
  const doorX = (BALCONY_DOOR.fromX + BALCONY_DOOR.toX) / 2
  const balconyPosts = [minX + 0.15, (minX + maxX) / 2, maxX - 0.15]
  const H = FLOOR_HEIGHT
  return <group>
    {/* Balcony columns down to the sidewalk (ruko style) and the frame for the string lights */}
    {balconyPosts.map((x) => <RBox key={x} position={[x, (H * 2 + 2.3) / 2, BALCONY.maxZ - 0.12]} size={[0.18, H * 2 + 2.3, 0.18]} radius={0.02} color={WALL}/>)}
    <RBox position={[(minX + maxX) / 2, H * 2 + 2.3, BALCONY.maxZ - 0.12]} size={[maxX - minX, 0.12, 0.14]} radius={0.02} color={WALL_TOP}/>
    <group position={[0, H * 2, 0]}>
      {slab.map(([x1, x2, z1, z2]) => <RBox key={`${x1},${z1}`} position={[(x1 + x2) / 2, -0.11, (z1 + z2) / 2]} size={[x2 - x1, 0.22, z2 - z1]} radius={0.01} color="#cfc6b5"/>)}
      {slab.slice(0, 4).map(([x1, x2, z1, z2]) => <Floor key={`f${x1},${z1}`} position={[(x1 + x2) / 2, 0.005, (z1 + z2) / 2]} size={[x2 - x1, z2 - z1]} map={wood} roughness={0.55}/>)}
      <Floor position={[(minX + maxX) / 2, 0.005, (BALCONY.minZ + BALCONY.maxZ) / 2]} size={[maxX - minX, BALCONY.maxZ - BALCONY.minZ]} map={balconyTiles} roughness={0.5}/>
      <Floor position={[(minX + PARTITION_X) / 2, 0.012, -2.4]} size={[PARTITION_X - minX - 0.4, 5]} map={bedroomRug}/>
      <Floor position={[LESEHAN_TABLE[0], 0.012, LESEHAN_TABLE[2]]} size={[3.4, 2.8]} map={lesehanRug}/>
      <Floor position={[(BATHROOM.minX + BATHROOM.maxX) / 2, 0.012, (BATHROOM.minZ + BATHROOM.maxZ) / 2]} size={[BATHROOM.maxX - BATHROOM.minX, BATHROOM.maxZ - BATHROOM.minZ]} map={tiles} roughness={0.3}/>
      {/* Walls: full at the back and sides, glass sliding doors onto the balcony */}
      <Wall from={[minX, minZ]} to={[maxX, minZ]}/>
      <Wall from={[minX, minZ]} to={[minX, maxZ]}/>
      <Wall from={[maxX, minZ]} to={[maxX, maxZ]}/>
      <Wall from={[minX, maxZ]} to={[BALCONY_DOOR.fromX, maxZ]} height={0.3}/>
      <Wall from={[BALCONY_DOOR.toX, maxZ]} to={[maxX, maxZ]} height={0.3}/>
      <GlassZ z={maxZ} fromX={minX} toX={BALCONY_DOOR.fromX} bottom={0.3} top={2.2}/>
      <GlassZ z={maxZ} fromX={BALCONY_DOOR.toX} toX={maxX} bottom={0.3} top={2.2}/>
      {[-6, -2.4, 2.6].filter((x) => x > minX + 1).map((x) => <Window key={x} position={[x, 1.55, minZ + 0.14]} night={night}/>)}
      <group rotation={[0, -Math.PI / 2, 0]} position={[maxX - 0.14, 1.55, 0.6]}><Window position={[0, 0, 0]} width={1.6} night={night}/></group>
      {/* Bedroom: one bed per agent, a glass partition, wardrobes and bedside tables */}
      <Wall from={[PARTITION_X, minZ]} to={[PARTITION_X, LOUNGE_PARTITION_END_Z]} height={0.9}/>
      <Glass x={PARTITION_X} fromZ={minZ} toZ={LOUNGE_PARTITION_END_Z} bottom={0.9}/>
      {layout.beds.map(([x, , z], index) => <Bed key={index} position={[x, 0, z]} color={blankets[index % blankets.length]}/>)}
      {[[-9.8, -1.6], [-12.4, -4.1], [-12.4, -1.6], [-15.0, -4.1], [-15.0, -1.6]].map(([x, z], index) => <Bed key={`extra-bed-${x}-${z}`} position={[x, 0, z]} color={blankets[(layout.beds.length + index) % blankets.length]}/>)}
      {layout.beds.filter(([, , z]) => z < -3).map(([x], index) => <Nightstand key={index} position={[x - 0.85, 0, minZ + 0.4]} night={night}/>)}
      {[-12.4, -15.0].map((x) => <Nightstand key={`extra-ns-${x}`} position={[x - 0.85, 0, minZ + 0.4]} night={night}/>)}
      <Wardrobe position={[minX + 0.4, 0, 1.4]} rotation={Math.PI / 2} open={wardrobeOpen[0]}/>
      <Wardrobe position={[minX + 0.4, 0, 2.8]} rotation={Math.PI / 2} open={wardrobeOpen[1]}/>
      <AirConditioner position={[(minX + PARTITION_X) / 2, 2.3, minZ + 0.125]}/>
      {/* Lesehan corner */}
      <LowTable position={[LESEHAN_TABLE[0], 0, LESEHAN_TABLE[2]]}/>
      {[[-1, 0, '#e9c46a'], [1, 0, '#2a9d8f'], [0, -0.85, '#e76f51'], [0, 0.85, '#3d7fd6']].map(([dx, dz, color]) => <FloorCushion key={color as string} position={[LESEHAN_TABLE[0] + (dx as number), 0, LESEHAN_TABLE[2] + (dz as number)]} color={color as string}/>)}
      <Bookshelf position={[6.5, 0, minZ + 0.3]}/>
      <Plant position={[1.1, 0, minZ + 0.5]} size={0.9}/>
      <Plant position={[maxX - 0.5, 0, maxZ - 0.5]}/>
      {/* Bathroom: kamar mandi with a bak mandi */}
      <Wall from={[BATHROOM.minX, minZ]} to={[BATHROOM.minX, BATHROOM.maxZ]} height={1.9}/>
      <Wall from={[BATHROOM.minX, BATHROOM.maxZ]} to={[8, BATHROOM.maxZ]} height={1}/>
      <Wall from={[8.9, BATHROOM.maxZ]} to={[maxX, BATHROOM.maxZ]} height={1}/>
      <BathroomFittings position={[8.2, 0, -2.6]}/>
      {/* Railing around the stairwell */}
      <Railing position={[(hole.minX + hole.maxX) / 2, 0, hole.minZ]} length={hole.maxX - hole.minX}/>
      <Railing position={[hole.maxX, 0, STAIRS.z]} length={hole.maxZ - hole.minZ} rotation={Math.PI / 2}/>
      {[...layout.beds.filter((_, index) => index % 2 === 0).map(([x, , z]): Vec3 => [x, 2.4, z + 0.6]), [-12.4, 2.4, -3.5] as Vec3, [-15.0, 2.4, -3.5] as Vec3, [LESEHAN_TABLE[0], 2.4, LESEHAN_TABLE[2]] as Vec3, [doorX, 2.4, 2] as Vec3].map((position) => <OfficeLight key={position.join(',')} position={position} night={night}/>)}
      {/* Balcony */}
      <Railing position={[(minX + maxX) / 2, 0, BALCONY.maxZ - 0.05]} length={maxX - minX}/>
      <Railing position={[minX + 0.05, 0, (BALCONY.minZ + BALCONY.maxZ) / 2]} length={BALCONY.maxZ - BALCONY.minZ} rotation={Math.PI / 2}/>
      <Railing position={[maxX - 0.05, 0, (BALCONY.minZ + BALCONY.maxZ) / 2]} length={BALCONY.maxZ - BALCONY.minZ} rotation={Math.PI / 2}/>
      <SideTable position={[BALCONY_TABLE[0], 0, BALCONY_TABLE[2]]}/>
      <RattanChair position={[BALCONY_TABLE[0] - 0.85, 0, BALCONY_TABLE[2]]} rotation={Math.PI / 2}/>
      <RattanChair position={[BALCONY_TABLE[0] + 0.85, 0, BALCONY_TABLE[2]]} rotation={-Math.PI / 2}/>
      <SideTable position={[-4.0, 0, BALCONY_TABLE[2]]}/>
      <RattanChair position={[-4.0 - 0.85, 0, BALCONY_TABLE[2]]} rotation={Math.PI / 2}/>
      <RattanChair position={[-4.0 + 0.85, 0, BALCONY_TABLE[2]]} rotation={-Math.PI / 2}/>
      <SideTable position={[-8.5, 0, BALCONY_TABLE[2]]}/>
      <RattanChair position={[-8.5 - 0.85, 0, BALCONY_TABLE[2]]} rotation={Math.PI / 2}/>
      <RattanChair position={[-8.5 + 0.85, 0, BALCONY_TABLE[2]]} rotation={-Math.PI / 2}/>
      <Hammock position={[HAMMOCK[0], 0, HAMMOCK[2]]}/>
      <ClothesLine position={[minX + 1.8, 0, 6.15]}/>
      <Plant position={[maxX - 0.5, 0, BALCONY.minZ + 0.5]} size={0.9}/>
      <Plant position={[minX + 0.5, 0, BALCONY.minZ + 0.5]} size={0.9}/>
      <StringLights position={[(minX + maxX) / 2, 2.15, BALCONY.maxZ - 0.12]} length={maxX - minX - 0.6} night={night}/>
    </group>
  </group>
}

function Outdoors({ night, layout }: { night: boolean; layout: OfficeLayout }) {
  // How far the building grew to the left for a larger crew; the grounds grow with it.
  const shift = layout.building.minX + 9.5
  const lawn = useMemo(() => grass([14, 12]), [])
  const road = useMemo(() => asphalt([8, 1]), [])
  const sidewalk = useMemo(() => pavingStones([14, 2]), [])
  const gang = useMemo(() => pavingStones([2, 5]), [])
  return <group>
    <Floor position={[shift / 2, -0.02, 6]} size={[60 - shift, 56]} map={lawn} roughness={1}/>
    <Floor position={[shift / 2, -0.005, 6.9]} size={[34 - shift, 5.4]} map={sidewalk} roughness={0.9}/>
    <Floor position={[shift / 2, -0.01, 12.1]} size={[60 - shift, 5]} map={road} roughness={0.95}/>
    {/* Path from the entrance to the sidewalk */}
    <Floor position={[5.8, 0, 4.7]} size={[1.8, 1]} map={sidewalk}/>
    {/* Merah Putih by the entrance */}
    <FlagPole position={FLAG}/>
    {/* The gang (alley) left of the building, with the street food out of the main view */}
    <Floor position={[layout.gangCenterX, -0.008, -0.4]} size={[3.6, 10]} map={gang} roughness={0.9}/>
    <group position={layout.baksoCart} rotation={[0, STALL_ROTATION, 0]}>
      <Gerobak position={[0, 0, 0]} night={night}/>
      <Vendor position={[-1.6, 0, 0]} rotation={Math.PI / 2} shirt="#f1f1ec" hat="peci"/>
    </group>
    <group position={layout.kopiBike} rotation={[0, STALL_ROTATION, 0]}>
      <KopiSepeda position={[0, 0, 0]} night={night}/>
      <Vendor position={[-1.35, 0, -0.1]} rotation={Math.PI / 2} shirt="#2f6d8f" hat="cap"/>
    </group>
    {/* AC outdoor units behind the building */}
    <AcOutdoorUnit position={[-5.3, 0, layout.building.minZ - 0.45]} rotation={Math.PI}/>
    <AcOutdoorUnit position={[TV[0] - 1.6, 0, layout.building.minZ - 0.45]} rotation={Math.PI}/>
    {/* Lantai 2: 3 AC outdoor units mounted on the back wall */}
    <AcOutdoorUnit position={[-5.3, FLOOR_HEIGHT, layout.building.minZ - 0.45]} rotation={Math.PI}/>
    <AcOutdoorUnit position={[TV[0] - 1.6, FLOOR_HEIGHT, layout.building.minZ - 0.45]} rotation={Math.PI}/>
    <AcOutdoorUnit position={[11.2, FLOOR_HEIGHT, layout.building.minZ - 0.45]} rotation={Math.PI}/>
    <StreetLamp position={[-8, 0, 9.3]} night={night}/>
    <StreetLamp position={[4, 0, 9.3]} night={night}/>
    {[[-12.8 + shift, -7.4, 1.3], [13.5, -7.2, 1.2], [-17.2 + shift, 2.6, 1.1], [18.6, 4.8, 1.3], [-10.5 + shift, 7.5, 1], [12, 8, 1.1], [-2, -8.5, 1.2], [6, -8, 1.1]].map(([x, z, size]) => <Tree key={`${x}${z}`} position={[x, 0, z]} size={size}/>)}
  </group>
}

/** 5-room classroom/lab building across the front road (z = 18.0 .. 23.4) with front terrace. */
function RoomSign({ position, label, used }: { position: [number, number, number]; label: string; used: boolean }) {
  const mesh = useRef<THREE.Mesh>(null)
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 160
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const color = used ? '#f472b6' : '#22d3ee'
      ctx.clearRect(0, 0, 512, 160)
      ctx.fillStyle = used ? 'rgba(244,114,182,0.12)' : 'rgba(34,211,238,0.12)'
      ctx.fillRect(0, 0, 512, 160)
      ctx.strokeStyle = color
      ctx.lineWidth = 5
      ctx.strokeRect(6, 6, 500, 148)
      // scanlines for the hologram look
      ctx.fillStyle = 'rgba(255,255,255,0.06)'
      for (let y = 0; y < 160; y += 6) ctx.fillRect(0, y, 512, 2)
      ctx.shadowColor = color
      ctx.shadowBlur = 18
      ctx.fillStyle = color
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold 44px sans-serif'
      const text = label.length > 20 ? `${label.slice(0, 19)}…` : label
      ctx.fillText(text, 256, 62)
      ctx.font = 'bold 26px sans-serif'
      ctx.fillText(used ? '● SEDANG DIPAKAI' : '○ TERSEDIA', 256, 120)
    }
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }, [label, used])
  useFrame(({ clock }) => {
    if (!mesh.current) return
    const t = clock.elapsedTime
    mesh.current.position.y = position[1] + Math.sin(t * 2 + position[0]) * 0.04
    const mat = mesh.current.material as THREE.MeshBasicMaterial
    mat.opacity = 0.75 + Math.sin(t * 9 + position[0]) * 0.08
  })
  return (
    <mesh ref={mesh} position={position} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[1.05, 0.36]}/>
      <meshBasicMaterial map={texture} transparent opacity={0.8} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false}/>
    </mesh>
  )
}

function ClassroomFloorRooms({ night, y = 0, cutAway, roomNames, roomUsed, offset = 0 }: { night: boolean; y?: number; cutAway: boolean; roomNames?: string[]; roomUsed?: boolean[]; offset?: number }) {
  const minX = -10
  const maxX = 10
  const minZ = 18.0
  const maxZ = 23.4
  const tiles = useMemo(() => tileFloor([8, 2]), [])
  return (
    <group position={[0, y, 0]}>
      <Floor position={[0, 0.006, (minZ + maxZ) / 2]} size={[maxX - minX, maxZ - minZ]} map={tiles} roughness={0.5}/>
      <Wall from={[minX, maxZ]} to={[maxX, maxZ]} height={FLOOR_HEIGHT}/>
      <Wall from={[minX, minZ]} to={[minX, maxZ]} height={FLOOR_HEIGHT}/>
      <Wall from={[maxX, minZ]} to={[maxX, maxZ]} height={FLOOR_HEIGHT}/>
      {[-6, -2, 2, 6].map((x) => <Wall key={x} from={[x, minZ]} to={[x, maxZ]} height={1.8}/>)}
      {CLASSROOMS.map((room, idx) => (
        <group key={room.name}>
          {!cutAway && <>
            <Wall from={[room.centerX - 2, minZ]} to={[room.centerX - 0.7, minZ]} height={FLOOR_HEIGHT}/>
            <Wall from={[room.centerX + 0.7, minZ]} to={[room.centerX + 2, minZ]} height={FLOOR_HEIGHT}/>
            <RBox position={[room.centerX, 2.5, minZ]} size={[1.4, 0.6, 0.14]} radius={0.02} color={WALL}/>
            <group position={[room.centerX - 1.35, 1.35, minZ - 0.1]} rotation={[0, Math.PI, 0]}><Window position={[0, 0, 0]} width={0.95} night={night}/></group>
            <group position={[room.centerX - 1.35, 1.35, minZ + 0.1]}><Window position={[0, 0, 0]} width={0.95} night={night}/></group>
          </>}
          <RoomSign position={[room.centerX + 1.35, 1.45, minZ - 0.15]} label={roomNames?.[offset + idx] ?? room.name} used={roomUsed?.[offset + idx] ?? false}/>
          <OfficeLight position={[room.centerX, 2.4, room.z]} night={night}/>
          <group position={[room.centerX, 2.2, maxZ - 0.14]} rotation={[0, Math.PI, 0]}><AirConditioner position={[0, 0, 0]}/></group>
          <AcOutdoorUnit position={[room.centerX, 1.5, maxZ + 0.16]}/>
        </group>
      ))}
    </group>
  )
}

function ClassroomLift({ x, z, night, doorOpen = [false, false] }: { x: number; z: number; night: boolean; doorOpen?: [boolean, boolean] }) {
  const left1 = useRef<THREE.Mesh>(null)
  const right1 = useRef<THREE.Mesh>(null)
  const left2 = useRef<THREE.Mesh>(null)
  const right2 = useRef<THREE.Mesh>(null)
  const openRef = useRef([0, 0])
  useFrame((_, delta) => {
    for (let i = 0; i < 2; i++) {
      openRef.current[i] += ((doorOpen[i] ? 1 : 0) - openRef.current[i]) * Math.min(1, delta * 8)
    }
    const o1 = 0.33 + openRef.current[0] * 0.45
    const o2 = 0.33 + openRef.current[1] * 0.45
    if (left1.current) left1.current.position.x = -o1
    if (right1.current) right1.current.position.x = o1
    if (left2.current) left2.current.position.x = -o2
    if (right2.current) right2.current.position.x = o2
  })
  return (
    <group position={[x, 0, z]}>
      {/* Hollow 2-floor elevator shaft (back, left, right, roof & floor slabs) so FPV can step inside */}
      <RBox position={[0, FLOOR_HEIGHT, 0.68]} size={[1.4, FLOOR_HEIGHT * 2, 0.08]} radius={0.01} color="#475569"/>
      <RBox position={[-0.68, FLOOR_HEIGHT, 0]} size={[0.08, FLOOR_HEIGHT * 2, 1.4]} radius={0.01} color="#475569"/>
      <RBox position={[0.68, FLOOR_HEIGHT, 0]} size={[0.08, FLOOR_HEIGHT * 2, 1.4]} radius={0.01} color="#475569"/>
      <RBox position={[0, FLOOR_HEIGHT * 2, 0]} size={[1.4, 0.1, 1.4]} radius={0.01} color="#334155"/>
      <RBox position={[0, FLOOR_HEIGHT, 0]} size={[1.36, 0.08, 1.36]} radius={0.01} color="#334155"/>
      {/* Ceiling lamp inside lift (Floor 1 & Floor 2) */}
      {[FLOOR_HEIGHT - 0.1, FLOOR_HEIGHT * 2 - 0.1].map((ly, i) => (
        <group key={i} position={[0, ly, 0]}>
          <mesh>
            <boxGeometry args={[0.5, 0.04, 0.5]}/>
            <meshStandardMaterial color="#e0f2fe" emissive="#bae6fd" emissiveIntensity={1.6}/>
          </mesh>
          <pointLight position={[0, -0.35, 0]} intensity={1.2} distance={3.5} color="#e0f2fe"/>
        </group>
      ))}
      {/* Floor 1 & Floor 2 lift doors facing the front terrace/balcony */}
      {[0, FLOOR_HEIGHT].map((y, idx) => (
        <group key={idx} position={[0, y, -0.71]}>
          <mesh ref={idx === 0 ? left1 : left2} position={[-0.33, 1.36, 0]}>
            <boxGeometry args={[0.66, 2.72, 0.04]}/>
            <meshStandardMaterial color="#94a3b8" metalness={0.5} roughness={0.3}/>
          </mesh>
          <mesh ref={idx === 0 ? right1 : right2} position={[0.33, 1.36, 0]}>
            <boxGeometry args={[0.66, 2.72, 0.04]}/>
            <meshStandardMaterial color="#94a3b8" metalness={0.5} roughness={0.3}/>
          </mesh>
          {/* Lift call button */}
          <mesh position={[0.58, 1.1, -0.02]}>
            <boxGeometry args={[0.08, 0.14, 0.03]}/>
            <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={night ? 1.5 : 0.8}/>
          </mesh>
        </group>
      ))}
    </group>
  )
}

function ClassroomBuilding({ night, classroomFloor = 0, roomNames, roomUsed, liftDoorOpen }: { night: boolean; classroomFloor?: 0 | 1 | 2; roomNames?: string[]; roomUsed?: boolean[]; liftDoorOpen?: [boolean, boolean] }) {
  const paving = useMemo(() => tileFloor([10, 2]), [])
  const minX = -10
  const maxX = 10
  const minZ = 18.0
  return <group>
    {/* Zebra cross from main entrance across the road */}
    {[9.8, 10.6, 11.4, 12.2, 13.0, 13.8, 14.6].map((z) => (
      <mesh key={z} position={[ENTRANCE_X, 0.02, z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.6, 0.35]}/>
        <meshStandardMaterial color="#e2e8f0" roughness={0.9}/>
      </mesh>
    ))}
    {/* Front terrace (teras) extended in front of the lift + 2 street lamps */}
    <Floor position={[0.45, 0.008, 16.3]} size={[maxX - minX + 2.2, 3.4]} map={paving} roughness={0.7}/>
    <StreetLamp position={[-6, 0, 14.9]} night={night}/>
    <StreetLamp position={[6, 0, 14.9]} night={night}/>
    {/* 2-floor box elevator (lift) at the corner of Ruang Praktikum + tree beside it */}
    <ClassroomLift x={maxX + 0.72} z={minZ + 0.72} night={night} doorOpen={liftDoorOpen}/>
    <Tree position={[maxX + 2.9, 0, minZ + 0.7]}/>
    {/* Trees behind the classroom building */}
    <Tree position={[-7, 0, 25.4]}/>
    <Tree position={[0, 0, 25.4]}/>
    <Tree position={[7, 0, 25.4]}/>
    {/* Floor 1: cut-away when viewing Kelas L1, solid walls otherwise */}
    <ClassroomFloorRooms night={night} y={0} cutAway={classroomFloor === 1} roomNames={roomNames} roomUsed={roomUsed} offset={0}/>
    {/* Floor 2 + front balcony with railing (hidden when viewing Kelas L1) */}
    {classroomFloor !== 1 && <>
      <ClassroomFloorRooms night={night} y={FLOOR_HEIGHT} cutAway={classroomFloor === 2} roomNames={roomNames} roomUsed={roomUsed} offset={5}/>
      {classroomFloor !== 2 && <RBox position={[0, FLOOR_HEIGHT * 2 + 0.08, (minZ + 23.4) / 2]} size={[maxX - minX + 0.28, 0.16, 23.4 - minZ + 0.28]} radius={0.02} color={WALL}/>}
      <Floor position={[0.45, FLOOR_HEIGHT, 16.8]} size={[maxX - minX + 2.2, 2.4]} map={paving} roughness={0.7}/>
      <RBox position={[0.45, FLOOR_HEIGHT - 0.05, 16.8]} size={[maxX - minX + 2.2, 0.08, 2.4]} radius={0.01} color="#94a3b8"/>
      <Railing position={[0.45, FLOOR_HEIGHT, 15.6]} length={22.2}/>
      <Railing position={[-10.65, FLOOR_HEIGHT, 16.8]} length={2.4} rotation={Math.PI / 2}/>
      <Railing position={[11.55, FLOOR_HEIGHT, 16.8]} length={2.4} rotation={Math.PI / 2}/>
    </>}
  </group>
}

/** The grounds plus the floor in view: lantai 1 as a cut-away, or lantai 2 on top of the closed building. */
export function Environment({ night = false, layout, floor = 1, classroomFloor = 0, tvTexture, onTvClick, wardrobeOpen = [false, false], roomNames, roomUsed, liftDoorOpen }: { night?: boolean; layout: OfficeLayout; floor?: FloorNumber; classroomFloor?: 0 | 1 | 2; tvTexture?: THREE.Texture | null; onTvClick?: (uvX: number) => void; wardrobeOpen?: [boolean, boolean]; roomNames?: string[]; roomUsed?: boolean[]; liftDoorOpen?: [boolean, boolean] }) {
  const upperLayout = useMemo(() => ({
    ...layout,
    building: { ...layout.building, minX: layout.building.minX - 5.2 },
  }), [layout])
  const pillarX = upperLayout.building.minX + 0.15
  const pillarH = floor === 3 ? FLOOR_HEIGHT * 2 : FLOOR_HEIGHT
  return <group>
    {floor === 1 && <Building night={night} layout={layout} tvTexture={tvTexture} onTvClick={onTvClick}/>}
    {floor === 2 && <><BuildingShell night={night} layout={layout}/><group position={[0, FLOOR_HEIGHT, 0]}><Building night={night} layout={upperLayout} showMeetingTable={false} stairwell tvTexture={tvTexture} onTvClick={onTvClick}/>{[-12.4, -15.0].flatMap((x) => [-3.5, -1, 1.8].map((z) => <OfficeLight key={`light-${x}-${z}`} position={[x, 2.55, z]} night={night}/>))}</group></>}
    {floor === 3 && <><BuildingShell night={night} layout={layout}/><group position={[0, FLOOR_HEIGHT, 0]}><BuildingShell night={night} layout={upperLayout} hasEntrance={false}/></group><UpperFloor night={night} layout={upperLayout} wardrobeOpen={wardrobeOpen}/></>}
    {floor >= 2 && <>
      <RBox position={[pillarX, pillarH / 2, layout.building.minZ + 0.15]} size={[0.18, pillarH, 0.18]} radius={0.02} color={WALL}/>
      <RBox position={[pillarX, pillarH / 2, layout.building.maxZ - 0.15]} size={[0.18, pillarH, 0.18]} radius={0.02} color={WALL}/>
    </>}
    <Outdoors night={night} layout={layout}/>
    <ClassroomBuilding night={night} classroomFloor={classroomFloor} roomNames={roomNames} roomUsed={roomUsed} liftDoorOpen={liftDoorOpen}/>
  </group>
}
