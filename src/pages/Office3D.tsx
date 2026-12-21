import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { officeStateBadge } from '../office-state.ts'
import { agentLook } from '../agents.ts'
import { BALCONY, BALCONY_DOOR, BALCONY_TABLE, BATHROOM, clampTarget, CLASSROOMS, createLayout, ENTRANCE_X, FLOOR_HEIGHT, floorOf, GAME_DOOR, GAME_ROOM, idlePlan, LOUNGE_PARTITION_END_Z, LOUNGE_SEATS, MEETING_TABLE, PARTITION_X, PING_PONG, placementFor, SOFA, STAIRS, walkPath3, type Floor, type OfficeLayout, type Placement, type Vec3 } from '../office3d-layout.ts'
import { Environment } from '../scene3d/environment.tsx'
import { RBox, WorkDesk } from '../scene3d/props.tsx'
import type { OfficeStation } from '../types.ts'

// 3D view of the same Office snapshot the 2D view renders. Positions come from each station's
// room, roomPosition and seat, so the 3D office shows exactly the states the server derived.

type Registry<T> = MutableRefObject<Map<string, T>>

/** Ground-floor spots outside the building (gang, sidewalk, yard) stay in view from lantai 2. */
function outdoors(x: number, z: number, layout: OfficeLayout): boolean {
  const { minX, maxX, maxZ } = layout.building
  const inGameRoom = x > GAME_ROOM.minX && x < GAME_ROOM.maxX && z > GAME_ROOM.minZ && z < GAME_ROOM.maxZ
  return x < minX || z > maxZ || (x > maxX && !inGameRoom)
}

const wardrobeSlots: [string | null, string | null] = [null, null]
const wardrobeInside: [boolean, boolean] = [false, false]
const wardrobeQueue: string[] = []
/** Set once the agent's hand has reached the wardrobe button; only then does the door slide open. */
const wardrobePressed: [boolean, boolean] = [false, false]
/** Arm extension needs ~0.5s to reach the button before the door opens. */
const PRESS_REACH_S = 0.5

function Character({ station, placement, layout, floor, onSelect, anchor }: { station: OfficeStation; placement: Placement; layout: OfficeLayout; floor: Floor; onSelect: (station: OfficeStation, trigger: HTMLElement | null) => void; anchor: (object: THREE.Object3D | null) => void }) {
  const root = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const [inPajamas, setInPajamas] = useState(false)
  const pajamasRef = useRef(false)
  const changeStage = useRef<'none' | 'press' | 'inside'>('none')
  const changeTimer = useRef(0)
  const myWardrobeSlot = useRef<0 | 1 | null>(null)
  const pendingAfterWardrobe = useRef<THREE.Vector3[]>([])
  const targetPajamas = useRef(false)
  const leftLeg = useRef<THREE.Mesh>(null)
  const rightLeg = useRef<THREE.Mesh>(null)
  const leftArm = useRef<THREE.Mesh>(null)
  const rightArm = useRef<THREE.Mesh>(null)
  const colors = agentLook(station.id)
  const offline = station.state === 'Offline'
  const unknown = station.state === 'Unknown'
  const tint = (color: string) => offline ? '#7b7f7d' : color
  // Only the first placement is applied as a prop; later changes are walked to via the aisle.
  const [start] = useState<Vec3>(() => placement.position)
  const path = useRef<THREE.Vector3[]>([])
  const deferredDest = useRef<Vec3 | null>(null)
  const destination = placement.position.join(',')
  useEffect(() => {
    const group = root.current
    if (!group) return
    // Already queuing / inside the wardrobe: finish changing first, then head to the new task.
    if (changeStage.current !== 'none') { deferredDest.current = placement.position; return }
    if (myWardrobeSlot.current !== null && wardrobeSlots[myWardrobeSlot.current] === station.id) wardrobeSlots[myWardrobeSlot.current] = null
    myWardrobeSlot.current = null
    const qiOld = wardrobeQueue.indexOf(station.id)
    if (qiOld >= 0) wardrobeQueue.splice(qiOld, 1)
    const from: Vec3 = [group.position.x, group.position.y, group.position.z]
    const wz = wardrobeSlots[0] === null ? 1.4 : wardrobeSlots[1] === null ? 2.8 : (station.seat % 2 === 0 ? 1.4 : 2.8)
    const wFront: Vec3 = [layout.building.minX - 5.2 + 1.15, FLOOR_HEIGHT * 2, wz]
    const wIn: Vec3 = [layout.building.minX - 5.2 + 0.3, FLOOR_HEIGHT * 2, wz]
    const wantsSleep = placement.pose === 'lie' && floorOf(placement.position) === 3
    if ((wantsSleep && !pajamasRef.current) || (!wantsSleep && pajamasRef.current)) {
      targetPajamas.current = wantsSleep
      changeStage.current = 'press'
      changeTimer.current = 0
      path.current = walkPath3(from, wFront, layout).map(([px, py, pz]) => new THREE.Vector3(px, py, pz))
      pendingAfterWardrobe.current = [
        new THREE.Vector3(...wIn),
        new THREE.Vector3(...wFront),
        ...walkPath3(wFront, placement.position, layout).map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
      ]
    } else {
      changeStage.current = 'none'
      pendingAfterWardrobe.current = []
      path.current = walkPath3(from, placement.position, layout).map(([px, py, pz]) => new THREE.Vector3(px, py, pz))
    }
    // placement.position is captured through `destination`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination])

  useFrame((state, delta) => {
    const group = root.current
    if (!group) return
    const time = state.clock.elapsedTime
    const next = path.current[0]
    let walking = false
    if (next) {
      const toNext = next.clone().sub(group.position)
      const distance = toNext.length()
      if (distance < 0.04) {
        path.current.shift()
      } else {
        walking = true
        group.position.add(toNext.clone().normalize().multiplyScalar(Math.min(distance, delta * 2.6)))
        if (Math.hypot(toNext.x, toNext.z) > 0.01) {
          const heading = Math.atan2(toNext.x, toNext.z)
          group.rotation.y += Math.atan2(Math.sin(heading - group.rotation.y), Math.cos(heading - group.rotation.y)) * 0.25
        }
      }
    } else if (changeStage.current === 'press') {
      const wantSlot: 0 | 1 = Math.abs(group.position.z - 1.4) < 0.7 ? 0 : 1
      const otherSlot: 0 | 1 = wantSlot === 0 ? 1 : 0
      if (myWardrobeSlot.current === null) {
        if (wardrobeSlots[wantSlot] === null) {
          wardrobeSlots[wantSlot] = station.id
          myWardrobeSlot.current = wantSlot
          const qi = wardrobeQueue.indexOf(station.id)
          if (qi >= 0) wardrobeQueue.splice(qi, 1)
          group.position.x = layout.building.minX - 5.2 + 1.15
          group.rotation.y = -Math.PI / 2
        } else if (wardrobeSlots[otherSlot] === null) {
          wardrobeSlots[otherSlot] = station.id
          myWardrobeSlot.current = otherSlot
          const qi = wardrobeQueue.indexOf(station.id)
          if (qi >= 0) wardrobeQueue.splice(qi, 1)
          const oz = otherSlot === 0 ? 1.4 : 2.8
          group.position.x = layout.building.minX - 5.2 + 1.15
          group.position.z = oz
          group.rotation.y = -Math.PI / 2
          if (pendingAfterWardrobe.current[0]) pendingAfterWardrobe.current[0].z = oz
          if (pendingAfterWardrobe.current[1]) pendingAfterWardrobe.current[1].z = oz
        } else {
          if (!wardrobeQueue.includes(station.id)) wardrobeQueue.push(station.id)
          const qi = wardrobeQueue.indexOf(station.id)
          const targetX = layout.building.minX - 5.2 + 1.15 + (qi + 1) * 0.75
          group.position.x += (targetX - group.position.x) * Math.min(1, delta * 5)
          group.rotation.y = -Math.PI / 2
          return
        }
      }
      changeTimer.current += delta
      if (myWardrobeSlot.current !== null && changeTimer.current >= PRESS_REACH_S) wardrobePressed[myWardrobeSlot.current] = true
      if (changeTimer.current >= 0.8) {
        changeStage.current = 'inside'
        changeTimer.current = 0
        const insidePt = pendingAfterWardrobe.current.shift()
        if (insidePt) path.current = [insidePt]
      }
    } else if (changeStage.current === 'inside') {
      if (myWardrobeSlot.current !== null) { wardrobeInside[myWardrobeSlot.current] = true; wardrobePressed[myWardrobeSlot.current] = false }
      changeTimer.current += delta
      if (changeTimer.current >= 5.0) {
        if (myWardrobeSlot.current !== null && wardrobeSlots[myWardrobeSlot.current] === station.id) {
          wardrobeSlots[myWardrobeSlot.current] = null
          wardrobeInside[myWardrobeSlot.current] = false
        }
        myWardrobeSlot.current = null
        changeStage.current = 'none'
        pajamasRef.current = targetPajamas.current
        setInPajamas(targetPajamas.current)
        const deferred = deferredDest.current
        deferredDest.current = null
        if (deferred && pendingAfterWardrobe.current[0]) {
          const front = pendingAfterWardrobe.current[0]
          path.current = [front, ...walkPath3([front.x, front.y, front.z], deferred, layout).map(([px, py, pz]) => new THREE.Vector3(px, py, pz))]
        } else {
          path.current = pendingAfterWardrobe.current
        }
        pendingAfterWardrobe.current = []
      }
    }
    // Only the floor in view is drawn; hide character only after stepping inside the wardrobe.
    const agentFloor = floorOf(group.position.y)
    group.visible = !(changeStage.current === 'inside' && path.current.length === 0) && (agentFloor === floor || (floor > 1 && agentFloor === 1 && outdoors(group.position.x, group.position.z, layout)))
    if (!walking && changeStage.current === 'none') group.rotation.y += Math.atan2(Math.sin(placement.facing - group.rotation.y), Math.cos(placement.facing - group.rotation.y)) * 0.12
    else if (!walking && changeStage.current === 'press') group.rotation.y = -Math.PI / 2
    const swing = walking ? Math.sin(time * 10) * 0.6 : 0
    const arrived = !walking && path.current.length === 0 && changeStage.current === 'none'
    const lying = arrived && placement.pose === 'lie'
    const onFloor = arrived && placement.pose === 'floor'
    // In bed (or the hammock) the body lines up with it exactly, not wherever the walk left it.
    if (lying) group.rotation.y = placement.facing
    const seated = arrived && (placement.seated || onFloor)
    if (leftLeg.current && rightLeg.current) {
      leftLeg.current.rotation.x = lying ? 0 : seated ? -Math.PI / 2.2 : swing
      rightLeg.current.rotation.x = lying ? 0 : seated ? -Math.PI / 2.2 : -swing
    }
    if (leftArm.current && rightArm.current) {
      const typing = arrived && placement.seated && !lying && !onFloor && (station.state === 'Working' || station.state === 'Reviewing')
      const talking = !walking && station.state === 'Collaborating'
      const pressing = !walking && changeStage.current === 'press' && myWardrobeSlot.current !== null
      const reach = pressing ? -1.5 * Math.min(1, changeTimer.current / PRESS_REACH_S) : 0
      leftArm.current.rotation.x = lying ? 0 : walking ? -swing : typing ? -1.1 + Math.sin(time * 14) * 0.12 : talking ? -0.4 + Math.sin(time * 3) * 0.3 : 0
      rightArm.current.rotation.x = lying ? 0 : pressing ? reach : walking ? swing : typing ? -1.1 + Math.cos(time * 14) * 0.12 : 0
    }
    if (body.current) {
      // Lying down: the body tips back so the head rests towards the pillow (local -z).
      body.current.rotation.x += ((lying ? -Math.PI / 2 : 0) - body.current.rotation.x) * 0.2
      const talk = station.state === 'Collaborating' && !walking ? Math.abs(Math.sin(time * 5)) * 0.03 : 0
      const breathe = station.state === 'Idle' ? Math.sin(time * (lying ? 1.2 : 2)) * 0.015 : 0
      body.current.position.y = lying ? (placement.height ?? 0.5) + 0.16 + breathe : (onFloor ? -0.5 : seated ? -0.14 : 0) + talk + breathe
    }
  })

  return <group ref={root} position={start}>
    <group ref={body} onClick={(event) => { event.stopPropagation(); onSelect(station, null) }} onPointerOver={() => { document.body.style.cursor = 'pointer' }} onPointerOut={() => { document.body.style.cursor = '' }}>
      <mesh ref={leftLeg} position={[-0.11, 0.66, 0]} castShadow geometry={legGeometry}><meshStandardMaterial color={tint(colors.pants)} roughness={0.8}/></mesh>
      <mesh ref={rightLeg} position={[0.11, 0.66, 0]} castShadow geometry={legGeometry}><meshStandardMaterial color={tint(colors.pants)} roughness={0.8}/></mesh>
      <RBox position={[0, 0.98, 0]} size={[0.48, 0.58, 0.3]} radius={0.07} color={inPajamas ? tint(colors.shirt) : '#1e293b'} roughness={0.85}/>
      {!inPajamas && <>
        <RBox position={[0, 1.12, 0.152]} size={[0.14, 0.24, 0.01]} radius={0.004} color="#f8fafc" shadow={false}/>
        <RBox position={[0, 1.05, 0.158]} size={[0.05, 0.26, 0.01]} radius={0.004} color="#b91c1c" shadow={false}/>
      </>}
      <mesh ref={leftArm} position={[-0.31, 1.2, 0]} castShadow geometry={armGeometry}><meshStandardMaterial color={inPajamas ? tint(colors.shirt) : '#1e293b'} roughness={0.85}/></mesh>
      <mesh ref={rightArm} position={[0.31, 1.2, 0]} castShadow geometry={armGeometry}><meshStandardMaterial color={inPajamas ? tint(colors.shirt) : '#1e293b'} roughness={0.85}/></mesh>
      <RBox position={[0, 1.5, 0]} size={[0.4, 0.4, 0.37]} radius={0.08} color={tint(colors.skin)} roughness={0.7}/>
      <RBox position={[0, 1.72, -0.02]} size={[0.43, 0.13, 0.41]} radius={0.05} color={tint(colors.hair)} roughness={0.9}/>
      <RBox position={[0, 1.58, -0.19]} size={[0.43, 0.3, 0.06]} radius={0.03} color={tint(colors.hair)} roughness={0.9}/>
      <RBox position={[-0.09, 1.52, 0.186]} size={[0.06, 0.07, 0.01]} radius={0.004} color="#17201e" shadow={false}/>
      <RBox position={[0.09, 1.52, 0.186]} size={[0.06, 0.07, 0.01]} radius={0.004} color="#17201e" shadow={false}/>
      <RBox position={[0, 1.4, 0.186]} size={[0.12, 0.025, 0.01]} radius={0.004} color="#9a5a44" shadow={false}/>
      {unknown && <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.45, 0.55, 24]}/><meshBasicMaterial color="#e9c47b" transparent opacity={0.85}/></mesh>}
      <object3D ref={anchor} position={[0, 2.05, 0]}/>
    </group>
  </group>
}

// Legs and arms pivot at the hip / shoulder: translate the geometry so its top sits at the origin.
const legGeometry = new THREE.BoxGeometry(0.17, 0.62, 0.2).translate(0, -0.31, 0)
const armGeometry = new THREE.BoxGeometry(0.12, 0.52, 0.14).translate(0, -0.26, 0)

/**
 * Screen-space labels: each frame, project every anchor into the canvas and move its DOM label
 * there directly (no React re-render). Labels live outside the Canvas, so they unmount cleanly
 * and use the page's own styles and focus handling.
 */
function LabelProjector({ anchors, labels }: { anchors: Registry<THREE.Object3D>; labels: Registry<HTMLElement> }) {
  const point = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    const projected: { element: HTMLElement; x: number; y: number; depth: number }[] = []
    for (const [key, object] of anchors.current) {
      const element = labels.current.get(key)
      if (!element) continue
      let shown = true
      for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) { shown = false; break }
      object.getWorldPosition(point).project(camera)
      const visible = shown && point.z < 1 && Math.abs(point.x) <= 1.1 && Math.abs(point.y) <= 1.1
      element.style.visibility = visible ? 'visible' : 'hidden'
      if (visible) projected.push({ element, x: ((point.x + 1) / 2) * size.width, y: ((1 - point.y) / 2) * size.height, depth: point.z })
    }
    // Nearest labels keep their spot; a farther label that would overlap one already placed is
    // lifted above it, so every agent stays readable and clickable.
    projected.sort((a, b) => a.depth - b.depth)
    const placed: { left: number; right: number; top: number; bottom: number }[] = []
    for (const label of projected) {
      const width = label.element.offsetWidth
      const height = label.element.offsetHeight
      const x = Math.min(Math.max(label.x, width / 2 + 4), size.width - width / 2 - 4)
      let bottom = label.y
      const left = x - width / 2
      const right = x + width / 2
      for (let guard = 0; guard < 6; guard += 1) {
        const hit = placed.find((box) => left < box.right && right > box.left && bottom - height < box.bottom && bottom > box.top)
        if (!hit) break
        bottom = hit.top - 4
      }
      placed.push({ left, right, top: bottom - height, bottom })
      label.element.style.transform = `translate(${x}px, ${Math.max(bottom, height + 4)}px) translate(-50%, -100%)`
      label.element.style.zIndex = String(Math.round((1 - label.depth) * 10_000))
    }
  })
  return null
}

export interface ViewHandle { reset: () => void; focusClassroom: (level?: 1 | 2) => void }

/** Orbit (drag), pan (right-drag, two fingers, arrow keys or pan mode) and zoom, kept in bounds. */
const Controls = forwardRef<ViewHandle, { panMode: boolean; keyTarget: HTMLElement | null; layout: OfficeLayout; elevation: number }>(function Controls({ panMode, keyTarget, layout, elevation }, handle) {
  const { camera, gl, size } = useThree()
  const controls = useRef<OrbitControls | null>(null)
  const { target: cameraTarget, offset: cameraOffset } = layout.camera
  const target = useMemo(() => new THREE.Vector3(...cameraTarget), [cameraTarget])
  const frame = useMemo(() => () => {
    const aspect = size.width / Math.max(size.height, 1)
    const offset = new THREE.Vector3(...cameraOffset)
    // Narrow (portrait) views need to back off so the whole building fits across.
    offset.setLength(offset.length() * Math.max(1, 1.2 / aspect))
    const focus = target.clone().set(aspect < 1 ? cameraTarget[0] - 1.4 : cameraTarget[0], cameraTarget[1] + elevation, aspect < 1 ? 0.8 : cameraTarget[2])
    const orbit = controls.current
    // An undamped update applies and clears any momentum left from an earlier drag,
    // so it has to happen before the camera is placed, not after.
    if (orbit) { orbit.enableDamping = false; orbit.update() }
    camera.position.copy(focus).add(offset)
    camera.lookAt(focus)
    if (!orbit) return
    orbit.target.copy(focus)
    orbit.update()
    orbit.enableDamping = true
  }, [camera, size.width, size.height, target, cameraOffset, cameraTarget, elevation])

  useEffect(() => {
    const orbit = new OrbitControls(camera, gl.domElement)
    orbit.enableDamping = true
    orbit.screenSpacePanning = false // pan across the floor, not up into the sky
    orbit.minDistance = 5
    orbit.maxDistance = 48
    orbit.minPolarAngle = 0.2
    orbit.maxPolarAngle = 1.32
    orbit.keyPanSpeed = 25
    controls.current = orbit
    frame()
    return () => { orbit.dispose(); controls.current = null }
    // frame() only sets the initial view; re-running it on resize is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl])
  useEffect(() => { frame() }, [frame])
  useEffect(() => {
    const orbit = controls.current
    if (!orbit) return
    orbit.mouseButtons.LEFT = panMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE
    orbit.mouseButtons.RIGHT = panMode ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN
    orbit.touches.ONE = panMode ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE
  }, [panMode])
  useEffect(() => {
    const orbit = controls.current
    if (!orbit || !keyTarget) return
    orbit.listenToKeyEvents(keyTarget)
    return () => orbit.stopListenToKeyEvents()
  }, [keyTarget])
  useImperativeHandle(handle, () => ({
    reset: frame,
    focusClassroom: (level: 1 | 2 = 1) => {
      const orbit = controls.current
      if (!orbit) return
      const y = (level - 1) * FLOOR_HEIGHT
      orbit.target.set(0, y + 0.5, 20.5)
      camera.position.set(0, y + 11, 8.5)
      orbit.update()
    },
  }), [frame, camera])

  useFrame(() => {
    const orbit = controls.current
    if (!orbit) return
    orbit.update()
    const [x, z] = clampTarget(orbit.target.x, orbit.target.z, layout.pan)
    if (x !== orbit.target.x || z !== orbit.target.z) {
      const shift = new THREE.Vector3(x - orbit.target.x, 0, z - orbit.target.z)
      orbit.target.add(shift)
      camera.position.add(shift)
    }
  })
  return null
})

function register<T>(registry: Registry<T>, key: string) {
  return (value: T | null) => { if (value) registry.current.set(key, value); else registry.current.delete(key) }
}

/** Current time, refreshed every `interval` ms. */
function useClock(interval: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), interval)
    return () => window.clearInterval(timer)
  }, [interval])
  return now
}

function useThemeName(): 'dark' | 'light' {
  const read = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
  const [theme, setTheme] = useState<'dark' | 'light'>(read)
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  return theme
}

/** Day in the light theme; evening in the dark theme, when the lamps in the scene switch on. */
function SkyCycle({ dark }: { dark: boolean }) {
  const cloudsRef = useRef<THREE.Group>(null)
  const starsRef = useRef<THREE.PointsMaterial>(null)
  const meteorRef = useRef<THREE.Group>(null)
  const stars = useMemo(() => {
    const pts: number[] = []
    for (let i = 0; i < 700; i += 1) {
      const a = (i * 137.5) % 360
      const r = 24 + (i % 40)
      pts.push(Math.cos(a) * r, 12 + (i % 30), Math.sin(a) * r)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return geo
  }, [])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (cloudsRef.current) cloudsRef.current.position.x = ((t * 0.6) % 50) - 25
    if (starsRef.current) starsRef.current.opacity = 0.55 + 0.45 * Math.sin(t * 2.5)
    if (meteorRef.current) {
      const cycle = t % 60
      const active = cycle < 2.2
      meteorRef.current.visible = active
      if (active) {
        const p = cycle / 2.2
        meteorRef.current.position.set(-28 + p * 56, 26 - p * 12, 26)
      }
    }
  })

  if (!dark) {
    return (
      <>
        <color attach="background" args={['#7ec8e3']}/>
        <group position={[10, 28, 16]}>
          <mesh><sphereGeometry args={[2.0, 24, 24]}/><meshBasicMaterial color="#fef08a"/></mesh>
          <mesh><sphereGeometry args={[3.4, 24, 24]}/><meshBasicMaterial color="#fde047" transparent opacity={0.28}/></mesh>
          <mesh><sphereGeometry args={[5.0, 24, 24]}/><meshBasicMaterial color="#fef9c3" transparent opacity={0.12}/></mesh>
        </group>
        <group ref={cloudsRef}>
          {[[-12, 26, 15], [2, 28, 18], [14, 25, 14]].map(([cx, cy, cz], i) => (
            <group key={i} position={[cx, cy, cz]}>
              <mesh position={[0, 0, 0]}><sphereGeometry args={[1.6, 12, 12]}/><meshBasicMaterial color="#ffffff" transparent opacity={0.9}/></mesh>
              <mesh position={[1.4, -0.2, 0]}><sphereGeometry args={[1.2, 12, 12]}/><meshBasicMaterial color="#ffffff" transparent opacity={0.9}/></mesh>
              <mesh position={[-1.3, -0.2, 0]}><sphereGeometry args={[1.1, 12, 12]}/><meshBasicMaterial color="#ffffff" transparent opacity={0.9}/></mesh>
            </group>
          ))}
        </group>
      </>
    )
  }

  return (
    <>
      <color attach="background" args={['#0b1220']}/>
      <mesh position={[4, 34, 8]}>
        <sphereGeometry args={[1.6, 20, 20]}/>
        <meshBasicMaterial color="#f8fafc"/>
      </mesh>
      <points geometry={stars}>
        <pointsMaterial ref={starsRef} color="#ffffff" size={0.3} transparent opacity={0.9} sizeAttenuation/>
      </points>
      <group ref={meteorRef} visible={false} rotation={[0, 0, -0.22]}>
        <mesh><sphereGeometry args={[0.25, 10, 10]}/><meshBasicMaterial color="#ffffff"/></mesh>
        <mesh position={[-1.8, 0, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.02, 0.18, 3.6, 8]}/><meshBasicMaterial color="#e0f2fe" transparent opacity={0.65}/></mesh>
      </group>
    </>
  )
}

function Lighting({ theme }: { theme: 'dark' | 'light' }) {
  const day = theme === 'light'
  return <>
    <color attach="background" args={[day ? '#bfe0ef' : '#1a2335']}/>
    <fog attach="fog" args={[day ? '#bfe0ef' : '#1a2335', 38, 75]}/>
    <hemisphereLight args={[day ? '#fff4e0' : '#7f95bd', day ? '#5d7a4c' : '#1e2620', day ? 1.1 : 0.32]}/>
    <directionalLight position={[10, 16, 9]} intensity={day ? 2.4 : 0.75} color={day ? '#fff1d6' : '#ff9a5a'} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-camera-left={-16} shadow-camera-right={16} shadow-camera-top={16} shadow-camera-bottom={-16} shadow-camera-far={60}/>
    <ambientLight intensity={day ? 0.35 : 0.14} color={day ? '#ffffff' : '#8fa4d8'}/>
  </>
}

const FLOORS: { floor: Floor; label: string; title: string }[] = [
  { floor: 3, label: 'Kamar & Balkon', title: 'Lantai 3: bedroom, lesehan and balcony' },
  { floor: 2, label: 'Kantor 2', title: 'Lantai 2: office, lounge, pantry and game room' },
  { floor: 1, label: 'Kantor 1', title: 'Lantai 1: office, lounge, pantry and game room' },
]
const FLOOR_KEY = 'mc.officeFloor'
const SLEEP_KEY = 'mc.officeSleep'

/** An on/off preference kept per browser. */
function useStoredFlag(key: string): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => { try { return localStorage.getItem(key) === '1' } catch { return false } })
  return [value, (next: boolean) => {
    setValue(next)
    try { localStorage.setItem(key, next ? '1' : '0') } catch { /* per-browser convenience only */ }
  }]
}

function useFloor(): [Floor, (floor: Floor) => void] {
  const [floor, setFloor] = useState<Floor>(() => {
    try {
      const saved = localStorage.getItem(FLOOR_KEY)
      return saved === '3' ? 3 : saved === '2' ? 2 : 1
    } catch { return 1 }
  })
  return [floor, (next: Floor) => {
    setFloor(next)
    try { localStorage.setItem(FLOOR_KEY, String(next)) } catch { /* per-browser convenience only */ }
  }]
}

function FirstPersonController({ layout, floor, onFloorChange, playerPos, onActivity, playerId, onLiftDoorChange }: { layout: OfficeLayout; floor: Floor; onFloorChange: (f: Floor) => void; playerPos: React.MutableRefObject<THREE.Vector3>; onActivity: (a: 'desk' | 'sofa' | null) => void; playerId: string; onLiftDoorChange: (open: [boolean, boolean]) => void }) {
  const { camera, gl } = useThree()
  const keys = useRef(new Set<string>())
  const yaw = useRef(0)
  const liftRide = useRef<{ active: boolean; timer: number; targetY: number }>({ active: false, timer: 0, targetY: 0 })
  const lastLiftDoor = useRef<[boolean, boolean]>([false, false])
  const pitch = useRef(0)
  const dragging = useRef(false)
  const last = useRef({ x: 0, y: 0 })
  const pose = useRef<'sit' | 'lie' | null>(null)
  const stairBase = useRef<number | null>(null)
  const floorRef = useRef(floor)
  floorRef.current = floor

  useEffect(() => {
    playerPos.current.set(ENTRANCE_X, (floor - 1) * FLOOR_HEIGHT, layout.building.maxZ + 2.2)
    yaw.current = 0
    pitch.current = 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      keys.current.add(e.code)
      if (e.code === 'KeyE') {
        if (pose.current) {
          if (pose.current === 'lie') playerPos.current.x += 0.9
          if (pose.current === 'sit') {
            if (Math.hypot(playerPos.current.x - SOFA[0], playerPos.current.z - SOFA[2]) < 1.5) {
              playerPos.current.z = SOFA[2] + 0.85
              void fetch('/api/multiplayer/tv', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ floor: floorRef.current, channel: 'menu', playerId }) }).catch(() => {})
            } else if (floorRef.current === 3 && Math.abs(playerPos.current.z - BALCONY_TABLE[2]) < 0.8) {
              playerPos.current.z = BALCONY_TABLE[2] - 0.8
            }
          }
          pose.current = null
          onActivity(null)
          return
        }
        const px = playerPos.current.x
        const pz = playerPos.current.z
        const currentFloor = floorRef.current
        const extraDesks: Vec3[] = currentFloor === 2 ? [
          ...[-2, -4.6, -7.2, -9.8].map((x): Vec3 => [x, FLOOR_HEIGHT, 1.8]),
          [-9.8, FLOOR_HEIGHT, -1],
          ...[-12.4, -15.0].flatMap((x) => [-3.5, -1, 1.8].filter((z) => !(x === -15.0 && z === -1)).map((z): Vec3 => [x, FLOOR_HEIGHT, z])),
        ] : []
        const allDesks = currentFloor === 1 ? layout.desks : currentFloor === 2 ? [...layout.desks.map(([x, , z]): Vec3 => [x, FLOOR_HEIGHT, z]), ...extraDesks] : []
        const extraBeds: Vec3[] = [[-9.8, FLOOR_HEIGHT * 2, -1.6], [-12.4, FLOOR_HEIGHT * 2, -4.1], [-12.4, FLOOR_HEIGHT * 2, -1.6], [-15.0, FLOOR_HEIGHT * 2, -4.1], [-15.0, FLOOR_HEIGHT * 2, -1.6]]
        const nearBed = currentFloor === 3 && [...layout.beds, ...extraBeds].find(([bx, , bz]) => Math.hypot(px - bx, pz - bz) < 1.5)
        const nearLounge = currentFloor <= 2 ? [...LOUNGE_SEATS, [SOFA[0] - 0.5, 0, SOFA[2]] as Vec3, [SOFA[0] + 0.5, 0, SOFA[2]] as Vec3]
          .filter(([lx, , lz]) => Math.hypot(px - lx, pz - lz) < 1.3)
          .sort((a, b) => Math.hypot(px - a[0], pz - a[2]) - Math.hypot(px - b[0], pz - b[2]))[0] : undefined
        const nearDesk = allDesks.find(([dx, , dz]) => Math.hypot(px - dx, pz - (dz - 0.65)) < 1.2)
        const balconySeats: [number, number, number][] = [
          [BALCONY_TABLE[0] - 0.85, BALCONY_TABLE[2], -Math.PI / 2],
          [BALCONY_TABLE[0] + 0.85, BALCONY_TABLE[2], Math.PI / 2],
          [-4.0 - 0.85, BALCONY_TABLE[2], -Math.PI / 2],
          [-4.0 + 0.85, BALCONY_TABLE[2], Math.PI / 2],
          [-8.5 - 0.85, BALCONY_TABLE[2], -Math.PI / 2],
          [-8.5 + 0.85, BALCONY_TABLE[2], Math.PI / 2],
        ]
        const nearBalcony = currentFloor === 3 && balconySeats.find(([bx, bz]) => Math.hypot(px - bx, pz - bz) < 1.8)
        if (nearBed) {
          playerPos.current.x = nearBed[0]
          playerPos.current.z = nearBed[2] - 0.65
          yaw.current = Math.PI
          pitch.current = 0.45
          pose.current = 'lie'
          onActivity(null)
        } else if (nearBalcony) {
          playerPos.current.x = nearBalcony[0]
          playerPos.current.z = nearBalcony[1]
          yaw.current = nearBalcony[2]
          pitch.current = 0
          pose.current = 'sit'
          onActivity(null)
        } else if (nearLounge) {
          playerPos.current.x = nearLounge[0]
          playerPos.current.z = nearLounge[2]
          yaw.current = 0
          pitch.current = 0
          pose.current = 'sit'
          onActivity('sofa')
        } else if (nearDesk) {
          playerPos.current.x = nearDesk[0]
          playerPos.current.z = nearDesk[2] - 0.65
          yaw.current = Math.PI
          pitch.current = 0
          pose.current = 'sit'
          onActivity('desk')
        }
      }
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.code)
    const onPointerDown = (e: PointerEvent) => { dragging.current = true; last.current = { x: e.clientX, y: e.clientY } }
    const onPointerUp = () => { dragging.current = false }
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging.current) return
      yaw.current -= (e.clientX - last.current.x) * 0.004
      pitch.current = Math.max(-1.2, Math.min(1.2, pitch.current - (e.clientY - last.current.y) * 0.004))
      last.current = { x: e.clientX, y: e.clientY }
    }
    const dom = gl.domElement
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    dom.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointermove', onPointerMove)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      dom.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointermove', onPointerMove)
    }
  }, [gl.domElement])

  useFrame((_, delta) => {
    const k = keys.current
    const forward = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0)
    const strafe = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0)
    const speed = 4.5 * Math.min(delta, 0.1)
    if (!pose.current && (forward !== 0 || strafe !== 0)) {
      const sin = Math.sin(yaw.current)
      const cos = Math.cos(yaw.current)
      const dx = (-sin * forward + cos * strafe) * speed
      const dz = (-cos * forward - sin * strafe) * speed
      const activeMinX = floor >= 2 ? layout.building.minX - 5.2 : layout.building.minX
      const nextX = Math.max(activeMinX - 6, Math.min(GAME_ROOM.maxX + 2, playerPos.current.x + dx))
      const nextZ = Math.max(layout.building.minZ - 2, Math.min(24, playerPos.current.z + dz))
      const blocked = (x: number, z: number) => {
        const b = layout.building
        const g = GAME_ROOM
        const inBuilding = x > activeMinX - 0.3 && x < b.maxX + 0.3 && z > b.minZ - 0.3 && z < (floor === 3 ? BALCONY.maxZ + 0.3 : b.maxZ + 0.3)
        const inGame = floor <= 2 && x > g.minX - 0.3 && x < g.maxX + 0.3 && z > g.minZ - 0.3 && z < g.maxZ + 0.3
        if (!inBuilding && !inGame) return false
        const hitBack = z < b.minZ + 0.35
        const hitFront = floor === 3
          ? (z > b.maxZ - 0.3 && z < b.maxZ + 0.3 && !(x >= BALCONY_DOOR.fromX && x <= BALCONY_DOOR.toX)) || z > BALCONY.maxZ - 0.3
          : inBuilding && z > b.maxZ - 0.35 && z < b.maxZ + 0.35 && (floor >= 2 || Math.abs(x - ENTRANCE_X) > 0.75)
        const hitLeft = x < activeMinX + 0.35
        const hitRight = floor === 3
          ? x > b.maxX - 0.35
          : (x > b.maxX - 0.35 && x < b.maxX + 0.35 && !(z >= GAME_DOOR.fromZ - 0.2 && z <= GAME_DOOR.toZ + 0.2)) || (inGame && x > g.maxX - 0.35)
        const hitGameFront = inGame && z > g.maxZ - 0.35
        const hitPingPong = inGame && Math.abs(x - PING_PONG[0]) < 1.3 && Math.abs(z - PING_PONG[2]) < 0.75
        const hitPartition = floor <= 2 && Math.abs(x - PARTITION_X) < 0.25 && z < LOUNGE_PARTITION_END_Z
        const hitMeetingTable = floor === 1 && Math.hypot(x - MEETING_TABLE[0], z - MEETING_TABLE[2]) < 1.15
        const hitMeetingWall = floor === 1 && Math.abs(x - (-3.2)) < 0.25 && z > 1
        const hitSofa = floor <= 2 && Math.abs(x - SOFA[0]) < 1.1 && Math.abs(z - SOFA[2]) < 0.55
        const hitPantry = floor <= 2 && x > 8.4 && z > -0.9 && z < 3.7
        const hitBathroom = floor === 3 && ((Math.abs(x - BATHROOM.minX) < 0.25 && z < BATHROOM.maxZ) || (Math.abs(z - BATHROOM.maxZ) < 0.25 && x > BATHROOM.minX && (x < 8.0 || x > 9.0)))
        const hitBed = floor === 3 && [...layout.beds, [-9.8, 0, -1.6], [-12.4, 0, -4.1], [-12.4, 0, -1.6], [-15.0, 0, -4.1], [-15.0, 0, -1.6]].some(([bx, , bz]) => Math.abs(x - bx) < 0.65 && Math.abs(z - bz) < 1.05)
        const hitBalcony = floor === 3 && Math.abs(z - BALCONY_TABLE[2]) < 0.5 && [BALCONY_TABLE[0], -4.0, -8.5].some((tx) => Math.abs(x - tx) < 1.25)
        const hitStairRailing = stairBase.current === null && floor >= 2 && ((x >= STAIRS.highX && x <= STAIRS.lowX && Math.abs(z - (STAIRS.z - STAIRS.width / 2)) < 0.25) || (floor === 3 && Math.abs(x - STAIRS.lowX) < 0.25 && Math.abs(z - STAIRS.z) < STAIRS.width / 2 + 0.1))
        const hitDesk = floor <= 2 && layout.desks.some(([dx, , dz]) => Math.abs(x - dx) < 0.85 && Math.abs(z - dz) < 0.5)
        const hitExtraDesk = floor === 2 && (
          [-2, -4.6, -7.2, -9.8].some((dx) => Math.abs(x - dx) < 0.85 && Math.abs(z - 1.8) < 0.5) ||
          (Math.abs(x - (-9.8)) < 0.85 && Math.abs(z - (-1)) < 0.5) ||
          [-12.4, -15.0].some((dx) => [-3.5, -1, 1.8].some((dz) => !(dx === -15.0 && dz === -1) && Math.abs(x - dx) < 0.85 && Math.abs(z - dz) < 0.5))
        )
        const hitClassroomLift = (
          (x > 9.95 && x < 11.5 && z > 19.2 && z < 19.6) ||
          (Math.abs(x - 10.0) < 0.35 && z > 17.95 && z < 19.5) ||
          (Math.abs(x - 11.42) < 0.35 && z > 17.95 && z < 19.5)
        )
        const hitClassroomBalcony = playerPos.current.y >= FLOOR_HEIGHT && z > 15.0 && (
          z < 15.85 || x < -10.35 || x > 11.25
        )
        const hitClassroom = (
          (z > 23.05 && x > -10.3 && x < 10.3) ||
          ((Math.abs(x - (-10)) < 0.45 || Math.abs(x - 10) < 0.45) && z > 17.7 && z < 23.6) ||
          ([-6, -2, 2, 6].some((px) => Math.abs(x - px) < 0.4 && z > 17.7 && z < 23.6)) ||
          (Math.abs(z - 18.0) < 0.45 && x > -10.3 && x < 10.3 && !CLASSROOMS.some((r) => Math.abs(x - r.centerX) < 0.65)) ||
          CLASSROOMS.some((r) => Math.abs(x - r.centerX) < 0.9 && Math.abs(z - r.z) < 0.55)
        )
        return hitBack || hitFront || hitLeft || hitRight || hitGameFront || hitPingPong || hitPartition || hitMeetingTable || hitMeetingWall || hitSofa || hitPantry || hitBathroom || hitBed || hitBalcony || hitStairRailing || hitDesk || hitExtraDesk || hitClassroomLift || hitClassroomBalcony || hitClassroom
      }
      // Sub-step movement (max 0.05 per step) so fast/diagonal frames can never tunnel through walls
      const dxTotal = nextX - playerPos.current.x
      const dzTotal = nextZ - playerPos.current.z
      const steps = Math.max(1, Math.ceil(Math.hypot(dxTotal, dzTotal) / 0.05))
      const stepX = dxTotal / steps
      const stepZ = dzTotal / steps
      for (let s = 0; s < steps; s++) {
        const sx = playerPos.current.x + stepX
        if (!blocked(sx, playerPos.current.z)) playerPos.current.x = sx
        const sz = playerPos.current.z + stepZ
        if (!blocked(playerPos.current.x, sz)) playerPos.current.z = sz
      }
    }
    const px = playerPos.current.x
    const pz = playerPos.current.z
    // Classroom lift interaction (open door -> step inside -> close 5s -> arrive & open)
    const curLiftIdx: 0 | 1 = playerPos.current.y >= FLOOR_HEIGHT * 0.5 ? 1 : 0
    const insideLift = px > 10.1 && px < 11.3 && pz >= 18.15 && pz < 19.3
    const nearLift = Math.abs(px - 10.72) < 0.85 && pz > 16.9 && pz < 18.15
    if (insideLift && !liftRide.current.active) {
      liftRide.current = { active: true, timer: 0, targetY: curLiftIdx === 0 ? FLOOR_HEIGHT : 0 }
    }
    const nextDoors: [boolean, boolean] = [false, false]
    if (liftRide.current.active) {
      liftRide.current.timer += Math.min(delta, 0.1)
      if (liftRide.current.timer >= 5.0) {
        playerPos.current.y = liftRide.current.targetY
        const destIdx: 0 | 1 = liftRide.current.targetY >= FLOOR_HEIGHT * 0.5 ? 1 : 0
        onFloorChange(destIdx === 1 ? 2 : 1)
        liftRide.current.active = false
        nextDoors[destIdx] = true
      }
    } else if (nearLift) {
      nextDoors[curLiftIdx] = true
    }
    if (nextDoors[0] !== lastLiftDoor.current[0] || nextDoors[1] !== lastLiftDoor.current[1]) {
      lastLiftDoor.current = nextDoors
      onLiftDoorChange(nextDoors)
    }
    if (Math.abs(pz - STAIRS.z) < 0.65 && px >= STAIRS.highX - 0.3 && px <= STAIRS.lowX + 0.3) {
      const t = Math.max(0, Math.min(1, (STAIRS.lowX - px) / (STAIRS.lowX - STAIRS.highX)))
      if (stairBase.current === null) {
        stairBase.current = t < 0.5 ? Math.min(2, floor) : Math.max(1, floor - 1)
      }
      playerPos.current.y = (stairBase.current - 1 + t) * FLOOR_HEIGHT
    } else {
      stairBase.current = null
      const f = floorOf(playerPos.current.y)
      if (f !== floor) onFloorChange(f)
    }
    const eyeHeight = pose.current === 'lie' ? 0.85 : pose.current === 'sit' ? 1.25 : 1.35
    camera.position.set(playerPos.current.x, playerPos.current.y + eyeHeight, playerPos.current.z)
    camera.rotation.order = 'YXZ'
    camera.rotation.set(pitch.current, yaw.current, 0)
  })
  return null
}

interface RemotePlayerState { id: string; x: number; y: number; z: number; yaw: number; floor: number }

function RemotePlayers({ myId, floor, fpv, playerPos, onRemoteTv, onRemoteSofa, onRemoteOwner }: { myId: string; floor: Floor; fpv: boolean; playerPos: React.MutableRefObject<THREE.Vector3>; onRemoteTv: (channel: 'menu' | 'music' | 'cartoon' | 'off') => void; onRemoteSofa: (onSofa: boolean) => void; onRemoteOwner: (owner: string | null) => void }) {
  const [others, setOthers] = useState<RemotePlayerState[]>([])
  const lastSend = useRef(0)

  useEffect(() => {
    const es = new EventSource('/api/multiplayer/stream')
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data) as { players?: RemotePlayerState[]; tv?: Record<number, string>; tvOwner?: Record<number, string | null> }
        if (Array.isArray(data.players)) {
          const remote = data.players.filter((p) => p.id !== myId)
          setOthers(remote)
          onRemoteSofa(remote.some((p) => p.floor === floor && Math.hypot(p.x - SOFA[0], p.z - SOFA[2]) < 1.2))
        }
        const ch = data.tv?.[floor]
        if (ch === 'menu' || ch === 'music' || ch === 'cartoon' || ch === 'off') onRemoteTv(ch)
        if (data.tvOwner) onRemoteOwner(data.tvOwner[floor] ?? null)
      } catch { /* ignore */ }
    }
    return () => { es.close() }
  }, [myId, floor, onRemoteTv, onRemoteSofa, onRemoteOwner])

  useEffect(() => {
    if (!fpv) void fetch('/api/multiplayer/leave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: myId }) }).catch(() => {})
    return () => { void fetch('/api/multiplayer/leave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: myId }) }).catch(() => {}) }
  }, [fpv, myId])

  useFrame(({ clock }) => {
    if (!fpv) return
    const now = clock.elapsedTime
    if (now - lastSend.current < 0.12) return
    lastSend.current = now
    void fetch('/api/multiplayer/pos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: myId, x: playerPos.current.x, y: playerPos.current.y, z: playerPos.current.z, yaw: 0, floor }),
    }).catch(() => {})
  })

  return (
    <>
      {others.filter((p) => p.floor === floor).map((p) => (
        <group key={p.id} position={[p.x, p.y, p.z]} rotation={[0, p.yaw, 0]}>
          <mesh position={[-0.1, 0.25, 0]} castShadow><boxGeometry args={[0.16, 0.5, 0.16]}/><meshStandardMaterial color="#1e293b"/></mesh>
          <mesh position={[0.1, 0.25, 0]} castShadow><boxGeometry args={[0.16, 0.5, 0.16]}/><meshStandardMaterial color="#1e293b"/></mesh>
          <mesh position={[0, 0.78, 0]} castShadow><boxGeometry args={[0.42, 0.56, 0.24]}/><meshStandardMaterial color="#38bdf8"/></mesh>
          <mesh position={[-0.28, 0.78, 0]} castShadow><boxGeometry args={[0.13, 0.5, 0.14]}/><meshStandardMaterial color="#38bdf8"/></mesh>
          <mesh position={[0.28, 0.78, 0]} castShadow><boxGeometry args={[0.13, 0.5, 0.14]}/><meshStandardMaterial color="#38bdf8"/></mesh>
          <mesh position={[0, 1.26, 0]} castShadow><boxGeometry args={[0.36, 0.36, 0.36]}/><meshStandardMaterial color="#f5d0b5"/></mesh>
          <mesh position={[0, 1.44, -0.02]} castShadow><boxGeometry args={[0.38, 0.1, 0.38]}/><meshStandardMaterial color="#3b2f2f"/></mesh>
        </group>
      ))}
    </>
  )
}

function WardrobeWatcher({ anchors, floor, minX, onChange }: { anchors: React.RefObject<Map<string, THREE.Object3D>>; floor: Floor; minX: number; onChange: (open: [boolean, boolean]) => void }) {
  const pos = useMemo(() => new THREE.Vector3(), [])
  const lastCheck = useRef(0)
  const prev = useRef<[boolean, boolean]>([false, false])
  useFrame(({ clock }) => {
    if (floor !== 3) { if (prev.current[0] || prev.current[1]) { prev.current = [false, false]; onChange([false, false]) } return }
    if (clock.elapsedTime - lastCheck.current < 0.15) return
    lastCheck.current = clock.elapsedTime
    let open0 = false
    let open1 = false
    const wx = minX - 5.2 + 0.85
    anchors.current.forEach((obj, key) => {
      if (!key.startsWith('agent-')) return
      let cur: THREE.Object3D | null = obj
      while (cur) { if (!cur.visible) return; cur = cur.parent }
      obj.getWorldPosition(pos)
      // Only someone actually stepping into/out of the wardrobe keeps it open; standing in front does not.
      if (Math.floor(pos.y / FLOOR_HEIGHT) + 1 === 3 && pos.x < minX - 5.2 + 0.95 && Math.abs(pos.x - wx) < 0.75) {
        if (Math.abs(pos.z - 1.4) < 0.6) open0 = true
        if (Math.abs(pos.z - 2.8) < 0.6) open1 = true
      }
    })
    if (wardrobePressed[0]) open0 = true
    if (wardrobePressed[1]) open1 = true
    if (wardrobeInside[0]) open0 = false
    if (wardrobeInside[1]) open1 = false
    if (open0 !== prev.current[0] || open1 !== prev.current[1]) {
      prev.current = [open0, open1]
      onChange([open0, open1])
    }
  })
  return null
}

function NpcSofaWatcher({ anchors, floor, onChange }: { anchors: React.RefObject<Map<string, THREE.Object3D>>; floor: Floor; onChange: (seated: boolean) => void }) {
  const pos = useMemo(() => new THREE.Vector3(), [])
  const lastCheck = useRef(0)
  const sitStart = useRef<number | null>(null)
  const prev = useRef(false)
  const lastPos = useRef(new Map<string, THREE.Vector3>())
  // Each floor has its own TV: re-detect from scratch whenever the viewed floor changes.
  useEffect(() => { prev.current = false; sitStart.current = null; lastPos.current.clear() }, [floor])
  useFrame(({ clock }) => {
    if (floor > 2) { sitStart.current = null; if (prev.current) { prev.current = false; onChange(false) } return }
    if (clock.elapsedTime - lastCheck.current < 0.2) return
    lastCheck.current = clock.elapsedTime
    let seated = false
    anchors.current.forEach((obj, key) => {
      if (!key.startsWith('agent-')) return
      obj.getWorldPosition(pos)
      const before = lastPos.current.get(key)
      const still = before ? before.distanceTo(pos) < 0.02 : false
      if (before) before.copy(pos); else lastPos.current.set(key, pos.clone())
      if (!still || Math.floor(pos.y / FLOOR_HEIGHT) + 1 !== floor) return
      // Whole sofa (both cushions) or either side armchair; passers-by are ignored because they are moving.
      const onSofa = pos.x > SOFA[0] - 1.7 && pos.x < SOFA[0] + 0.9 && pos.z > -2.3 && pos.z < -1.3
      if (onSofa || LOUNGE_SEATS.some(([lx, , lz]) => Math.hypot(pos.x - lx, pos.z - lz) < 0.6)) seated = true
    })
    if (seated) {
      if (sitStart.current === null) sitStart.current = clock.elapsedTime
      if (!prev.current && clock.elapsedTime - sitStart.current >= 1.0) { prev.current = true; onChange(true) }
    } else {
      sitStart.current = null
      if (prev.current) { prev.current = false; onChange(false) }
    }
  })
  return null
}

function TvVideoController({ src, muted, onTexture }: { src: string; muted: boolean; onTexture: (tex: THREE.VideoTexture | null) => void }) {
  const texRef = useRef<THREE.VideoTexture | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    const video = document.createElement('video')
    video.src = src
    video.loop = true
    video.playsInline = true
    video.autoplay = true
    video.muted = muted
    videoRef.current = video
    const vt = new THREE.VideoTexture(video)
    vt.colorSpace = THREE.SRGBColorSpace
    texRef.current = vt
    onTexture(vt)
    void video.play().catch(() => {
      video.muted = true
      void video.play().catch(() => {})
    })
    return () => {
      onTexture(null)
      video.pause()
      video.src = ''
      video.load()
      vt.dispose()
      texRef.current = null
      videoRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src])

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted
  }, [muted])

  useFrame(() => {
    if (texRef.current && videoRef.current && videoRef.current.readyState >= 2) texRef.current.needsUpdate = true
  })

  return null
}

function ClassroomDoor({ x, y = 0, z, anchors, playerPos }: { x: number; y?: number; z: number; anchors: React.RefObject<Map<string, THREE.Object3D>>; playerPos: React.MutableRefObject<THREE.Vector3> }) {
  const left = useRef<THREE.Mesh>(null)
  const right = useRef<THREE.Mesh>(null)
  const open = useRef(0)
  const worldPos = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, delta) => {
    let near = false
    anchors.current.forEach((obj, key) => {
      if (!key.startsWith('agent-')) return
      obj.getWorldPosition(worldPos)
      if (Math.abs(worldPos.y - y) < FLOOR_HEIGHT && Math.abs(worldPos.x - x) < 0.95 && Math.abs(worldPos.z - z) < 0.85) near = true
    })
    if (Math.abs(playerPos.current.y - y) < FLOOR_HEIGHT && Math.abs(playerPos.current.x - x) < 0.95 && Math.abs(playerPos.current.z - z) < 0.85) near = true
    open.current += ((near ? 1 : 0) - open.current) * Math.min(1, delta * 10)
    const offset = 0.35 + open.current * 0.6
    if (left.current) left.current.position.x = -offset
    if (right.current) right.current.position.x = offset
  })
  return (
    <group position={[x, y, z]}>
      <mesh ref={left} position={[-0.35, 1.1, 0]}>
        <boxGeometry args={[0.7, 2.2, 0.06]}/>
        <meshStandardMaterial color="#93c5fd" transparent opacity={0.45} roughness={0.15}/>
      </mesh>
      <mesh ref={right} position={[0.35, 1.1, 0]}>
        <boxGeometry args={[0.7, 2.2, 0.06]}/>
        <meshStandardMaterial color="#93c5fd" transparent opacity={0.45} roughness={0.15}/>
      </mesh>
    </group>
  )
}

function AutomaticDoor({ anchors, z, playerPos }: { anchors: React.RefObject<Map<string, THREE.Object3D>>; z: number; playerPos: React.MutableRefObject<THREE.Vector3> }) {
  const left = useRef<THREE.Mesh>(null)
  const right = useRef<THREE.Mesh>(null)
  const open = useRef(0)
  const worldPos = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, delta) => {
    let near = false
    anchors.current.forEach((obj, key) => {
      if (!key.startsWith('agent-')) return
      obj.getWorldPosition(worldPos)
      const dx = worldPos.x - ENTRANCE_X
      const dz = worldPos.z - z
      if (worldPos.y < FLOOR_HEIGHT && Math.abs(dx) < 0.85 && Math.abs(dz) < 0.65) near = true
    })
    if (playerPos.current.y < FLOOR_HEIGHT && Math.abs(playerPos.current.x - ENTRANCE_X) < 0.85 && Math.abs(playerPos.current.z - z) < 0.65) near = true
    open.current += ((near ? 1 : 0) - open.current) * Math.min(1, delta * 10)
    const offset = 0.45 + open.current * 0.7
    if (left.current) left.current.position.x = -offset
    if (right.current) right.current.position.x = offset
  })
  return (
    <group position={[ENTRANCE_X, 0, z]}>
      <mesh position={[0, 0.015, 0]}>
        <boxGeometry args={[1.6, 0.02, 1.2]}/>
        <meshStandardMaterial color="#3b4d59" roughness={0.9}/>
      </mesh>
      <group position={[0, 1.15, 0]}>
        <mesh ref={left} position={[-0.45, 0, 0]}>
          <boxGeometry args={[0.88, 2.25, 0.05]}/>
          <meshStandardMaterial color="#cfe8ee" transparent opacity={0.35} roughness={0.05}/>
        </mesh>
        <mesh ref={right} position={[0.45, 0, 0]}>
          <boxGeometry args={[0.88, 2.25, 0.05]}/>
          <meshStandardMaterial color="#cfe8ee" transparent opacity={0.35} roughness={0.05}/>
        </mesh>
      </group>
    </group>
  )
}

const GUARD_IDS = ['satpam-1', 'satpam-2', 'satpam-3', 'satpam-4'] as const
const GUARD_CYCLE_MS = 290_000 // ~80s jaga + ~30s duduk kantor L1 (~10s duduk) + 180s istirahat NPC
const GUARD_DUTY_MS = 80_000
const GUARD_DESK_MS = 110_000

function guardAssignment(index: number, now: number, layout: OfficeLayout, restPlan: Map<number, { stop: { label: string }; placement: Placement }>): { placement: Placement; duty: string } {
  const shifted = now + index * 20_000
  const cycle = Math.floor(shifted / GUARD_CYCLE_MS)
  const inCycle = shifted % GUARD_CYCLE_MS
  if (inCycle < GUARD_DUTY_MS) {
    const post = (cycle + index) % 4
    if (post === 0) return { placement: { position: [ENTRANCE_X + 1.15, 0, layout.building.maxZ + 0.9], facing: 0, seated: false }, duty: 'Jaga Pintu Depan' }
    if (post === 1) return { placement: { position: [1.2, 0, 1.2], facing: Math.PI / 2, seated: false }, duty: 'Jaga Lantai 1' }
    if (post === 2) return { placement: { position: [1.2, FLOOR_HEIGHT, 1.2], facing: Math.PI / 2, seated: false }, duty: 'Jaga Lantai 2' }
    return { placement: { position: [1.2, FLOOR_HEIGHT * 2, 1.2], facing: Math.PI / 2, seated: false }, duty: 'Jaga Lantai 3' }
  }
  if (inCycle < GUARD_DESK_MS) {
    const desk = layout.desks[index % layout.desks.length]
    return { placement: { position: [desk[0], 0, desk[2] - 0.78], facing: 0, seated: true }, duty: 'Laporan di Kantor L1' }
  }
  const rest = restPlan.get(100 + index)
  if (rest) return { placement: rest.placement, duty: rest.placement.label ?? rest.stop.label }
  return { placement: { position: [ENTRANCE_X - 1.15, 0, layout.building.maxZ + 0.9], facing: 0, seated: false }, duty: 'Istirahat' }
}

function GuardCharacter({ guardId, isAtDesk, onDeskSeated, placement, layout, floor, anchor }: { guardId: string; isAtDesk: boolean; onDeskSeated?: (seated: boolean) => void; placement: Placement; layout: OfficeLayout; floor: Floor; anchor: (object: THREE.Object3D | null) => void }) {
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const [inPajamas, setInPajamas] = useState(false)
  const pajamasRef = useRef(false)
  const changeStage = useRef<'none' | 'press' | 'inside'>('none')
  const changeTimer = useRef(0)
  const myWardrobeSlot = useRef<0 | 1 | null>(null)
  const pendingAfterWardrobe = useRef<THREE.Vector3[]>([])
  const targetPajamas = useRef(false)
  const lastReportedSeated = useRef(false)
  const leftLeg = useRef<THREE.Group>(null)
  const rightLeg = useRef<THREE.Group>(null)
  const leftArm = useRef<THREE.Group>(null)
  const rightArm = useRef<THREE.Group>(null)
  const current = useRef<THREE.Vector3>(new THREE.Vector3(...placement.position))
  const path = useRef<Vec3[]>([])
  const targetKey = `${placement.position.join(',')}`
  const lastTargetKey = useRef(targetKey)
  const deferredDest = useRef<Vec3 | null>(null)

  const releaseWardrobe = () => {
    if (myWardrobeSlot.current !== null) {
      if (wardrobeSlots[myWardrobeSlot.current] === guardId) wardrobeSlots[myWardrobeSlot.current] = null
      wardrobeInside[myWardrobeSlot.current] = false
      myWardrobeSlot.current = null
    }
    const qi = wardrobeQueue.indexOf(guardId)
    if (qi >= 0) wardrobeQueue.splice(qi, 1)
  }

  useEffect(() => () => { releaseWardrobe() }, [guardId])

  useEffect(() => {
    if (lastTargetKey.current === targetKey) return
    lastTargetKey.current = targetKey
    // Already queuing / inside the wardrobe: finish changing first (late is fine), then go on duty.
    if (changeStage.current !== 'none') { deferredDest.current = placement.position; return }
    releaseWardrobe()
    const start: Vec3 = [current.current.x, current.current.y, current.current.z]
    const wz = wardrobeSlots[0] === null ? 1.4 : wardrobeSlots[1] === null ? 2.8 : (Math.abs(Math.round(placement.position[0])) % 2 === 0 ? 1.4 : 2.8)
    const wFront: Vec3 = [layout.building.minX - 5.2 + 1.15, FLOOR_HEIGHT * 2, wz]
    const wIn: Vec3 = [layout.building.minX - 5.2 + 0.3, FLOOR_HEIGHT * 2, wz]
    const wantsSleep = placement.pose === 'lie' && floorOf(placement.position) === 3
    if ((wantsSleep && !pajamasRef.current) || (!wantsSleep && pajamasRef.current)) {
      targetPajamas.current = wantsSleep
      changeStage.current = 'press'
      changeTimer.current = 0
      path.current = walkPath3(start, wFront, layout)
      pendingAfterWardrobe.current = [new THREE.Vector3(...wIn), new THREE.Vector3(...wFront), ...walkPath3(wFront, placement.position, layout).map(([x, y, z]) => new THREE.Vector3(x, y, z))]
    } else {
      changeStage.current = 'none'
      pendingAfterWardrobe.current = []
      path.current = walkPath3(start, placement.position, layout)
    }
  }, [targetKey, placement.position, placement.pose, layout, guardId])

  useFrame(({ clock }, delta) => {
    if (!group.current) return
    const dt = Math.min(delta, 0.1)
    let walking = false
    if (path.current.length > 0) {
      const next = path.current[0]
      const dx = next[0] - current.current.x
      const dy = next[1] - current.current.y
      const dz = next[2] - current.current.z
      const dist = Math.hypot(dx, dy, dz)
      const step = 2.2 * dt
      if (dist <= step) {
        current.current.set(next[0], next[1], next[2])
        path.current.shift()
      } else {
        current.current.x += (dx / dist) * step
        current.current.y += (dy / dist) * step
        current.current.z += (dz / dist) * step
        group.current.rotation.y = Math.atan2(dx, dz)
        walking = true
      }
    } else if (changeStage.current === 'press') {
      const wantSlot: 0 | 1 = Math.abs(current.current.z - 1.4) < 0.7 ? 0 : 1
      const otherSlot: 0 | 1 = wantSlot === 0 ? 1 : 0
      if (myWardrobeSlot.current === null) {
        if (wardrobeSlots[wantSlot] === null) {
          wardrobeSlots[wantSlot] = guardId
          myWardrobeSlot.current = wantSlot
          const qi = wardrobeQueue.indexOf(guardId)
          if (qi >= 0) wardrobeQueue.splice(qi, 1)
          current.current.x = layout.building.minX - 5.2 + 1.15
          group.current.rotation.y = -Math.PI / 2
        } else if (wardrobeSlots[otherSlot] === null) {
          wardrobeSlots[otherSlot] = guardId
          myWardrobeSlot.current = otherSlot
          const qi = wardrobeQueue.indexOf(guardId)
          if (qi >= 0) wardrobeQueue.splice(qi, 1)
          const oz = otherSlot === 0 ? 1.4 : 2.8
          current.current.x = layout.building.minX - 5.2 + 1.15
          current.current.z = oz
          group.current.rotation.y = -Math.PI / 2
          if (pendingAfterWardrobe.current[0]) pendingAfterWardrobe.current[0].z = oz
          if (pendingAfterWardrobe.current[1]) pendingAfterWardrobe.current[1].z = oz
        } else {
          if (!wardrobeQueue.includes(guardId)) wardrobeQueue.push(guardId)
          const qi = wardrobeQueue.indexOf(guardId)
          const targetX = layout.building.minX - 5.2 + 1.15 + (qi + 1) * 0.75
          current.current.x += (targetX - current.current.x) * Math.min(1, dt * 5)
          group.current.position.copy(current.current)
          group.current.rotation.y = -Math.PI / 2
          return
        }
      }
      changeTimer.current += dt
      if (myWardrobeSlot.current !== null && changeTimer.current >= PRESS_REACH_S) wardrobePressed[myWardrobeSlot.current] = true
      if (changeTimer.current >= 0.8) {
        changeStage.current = 'inside'
        changeTimer.current = 0
        const insidePt = pendingAfterWardrobe.current.shift()
        if (insidePt) path.current = [[insidePt.x, insidePt.y, insidePt.z]]
      }
    } else if (changeStage.current === 'inside') {
      if (myWardrobeSlot.current !== null) { wardrobeInside[myWardrobeSlot.current] = true; wardrobePressed[myWardrobeSlot.current] = false }
      changeTimer.current += dt
      if (changeTimer.current >= 5.0) {
        releaseWardrobe()
        changeStage.current = 'none'
        pajamasRef.current = targetPajamas.current
        setInPajamas(targetPajamas.current)
        const deferred = deferredDest.current
        deferredDest.current = null
        const front = pendingAfterWardrobe.current[0]
        path.current = deferred && front
          ? [[front.x, front.y, front.z], ...walkPath3([front.x, front.y, front.z], deferred, layout)]
          : pendingAfterWardrobe.current.map((v) => [v.x, v.y, v.z])
        pendingAfterWardrobe.current = []
      }
    } else {
      group.current.rotation.y = placement.facing
    }
    group.current.position.copy(current.current)
    const agentFloor = floorOf(current.current.y)
    group.current.visible = !(changeStage.current === 'inside' && path.current.length === 0) && (agentFloor === floor || (floor > 1 && agentFloor === 1 && outdoors(current.current.x, current.current.z, layout)))
    const swing = walking ? Math.sin(clock.elapsedTime * 10) * 0.45 : 0
    const arrived = !walking && path.current.length === 0 && changeStage.current === 'none'
    const lying = arrived && placement.pose === 'lie'
    const onFloor = arrived && placement.pose === 'floor'
    const seated = arrived && (placement.seated || onFloor)
    const seatedAtDesk = seated && isAtDesk
    if (onDeskSeated && seatedAtDesk !== lastReportedSeated.current) {
      lastReportedSeated.current = seatedAtDesk
      onDeskSeated(seatedAtDesk)
    }
    if (body.current) {
      body.current.rotation.x = lying ? -Math.PI / 2 : 0
      body.current.position.y = lying ? (placement.height ?? 0.5) + 0.16 : onFloor ? -0.22 : seated ? -0.06 : 0
    }
    if (leftLeg.current) leftLeg.current.rotation.x = seated ? -Math.PI / 2 : swing
    if (rightLeg.current) rightLeg.current.rotation.x = seated ? -Math.PI / 2 : -swing
    const typing = seatedAtDesk && !onFloor && !lying
    if (leftArm.current) leftArm.current.rotation.x = typing ? -1.1 + Math.sin(clock.elapsedTime * 14) * 0.12 : -swing * 0.8
    if (rightArm.current) rightArm.current.rotation.x = !walking && changeStage.current === 'press' && myWardrobeSlot.current !== null ? -1.5 * Math.min(1, changeTimer.current / PRESS_REACH_S) : typing ? -1.1 + Math.cos(clock.elapsedTime * 14) * 0.12 : swing * 0.8
  })

  return (
    <group ref={group} position={placement.position}>
      <object3D ref={anchor} position={[0, 2.05, 0]}/>
      <group ref={body}>
        <group ref={leftLeg} position={[-0.1, 0.5, 0]}>
          <mesh position={[0, -0.25, 0]} castShadow><boxGeometry args={[0.16, 0.5, 0.16]}/><meshStandardMaterial color="#0f172a"/></mesh>
        </group>
        <group ref={rightLeg} position={[0.1, 0.5, 0]}>
          <mesh position={[0, -0.25, 0]} castShadow><boxGeometry args={[0.16, 0.5, 0.16]}/><meshStandardMaterial color="#0f172a"/></mesh>
        </group>
        <mesh position={[0, 0.78, 0]} castShadow><boxGeometry args={[0.42, 0.56, 0.24]}/><meshStandardMaterial color={inPajamas ? '#cbd5e1' : '#1e3a8a'}/></mesh>
        {!inPajamas && <mesh position={[0, 0.92, 0.125]}><boxGeometry args={[0.14, 0.08, 0.01]}/><meshStandardMaterial color="#fbbf24"/></mesh>}
        <group ref={leftArm} position={[-0.28, 1.02, 0]}>
          <mesh position={[0, -0.24, 0]} castShadow><boxGeometry args={[0.13, 0.5, 0.14]}/><meshStandardMaterial color={inPajamas ? '#cbd5e1' : '#e2e8f0'}/></mesh>
        </group>
        <group ref={rightArm} position={[0.28, 1.02, 0]}>
          <mesh position={[0, -0.24, 0]} castShadow><boxGeometry args={[0.13, 0.5, 0.14]}/><meshStandardMaterial color={inPajamas ? '#cbd5e1' : '#e2e8f0'}/></mesh>
        </group>
        <mesh position={[0, 1.26, 0]} castShadow><boxGeometry args={[0.36, 0.36, 0.36]}/><meshStandardMaterial color="#f5d0b5"/></mesh>
        <mesh position={[-0.08, 1.28, 0.185]}><boxGeometry args={[0.05, 0.05, 0.01]}/><meshStandardMaterial color="#111827"/></mesh>
        <mesh position={[0.08, 1.28, 0.185]}><boxGeometry args={[0.05, 0.05, 0.01]}/><meshStandardMaterial color="#111827"/></mesh>
        <mesh position={[0, 1.18, 0.185]}><boxGeometry args={[0.1, 0.03, 0.01]}/><meshStandardMaterial color="#7c2d12"/></mesh>
        {!inPajamas && <>
          <mesh position={[0, 1.46, 0]} castShadow><boxGeometry args={[0.4, 0.12, 0.4]}/><meshStandardMaterial color="#0f172a"/></mesh>
          <mesh position={[0, 1.42, 0.22]} castShadow><boxGeometry args={[0.36, 0.04, 0.14]}/><meshStandardMaterial color="#0f172a"/></mesh>
        </>}
      </group>
    </group>
  )
}

interface MahalabPermohonan {
  id: string
  nim?: string
  nama: string
  ruang?: string
  tgl?: string
  jam?: string
  agenda?: string
  dosenPembimbing?: string
  verifikator?: string
  status: string
}

function parseJamRange(jam?: string): [number, number] | null {
  if (!jam) return null
  const m = jam.match(/(\d{1,2})[:.](\d{2})\s*[-–]\s*(\d{1,2})[:.](\d{2})/)
  if (!m) return null
  return [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])]
}

function schedulesOverlap(a: MahalabPermohonan, b: MahalabPermohonan): boolean {
  if (a.tgl && b.tgl && a.tgl !== b.tgl) return false
  const ra = parseJamRange(a.jam)
  const rb = parseJamRange(b.jam)
  if (!ra || !rb) return true
  return ra[0] < rb[1] && rb[0] < ra[1]
}

const isWaitingStatus = (s: string) => s === 'menunggu' || s === 'pending'

const TRAFFIC_CARS = [
  { color: '#2563eb', laneZ: 10.5, dir: 1, offset: 0, speed: 5.5 },
  { color: '#dc2626', laneZ: 12.5, dir: -1, offset: 36, speed: 6.0 },
  { color: '#16a34a', laneZ: 10.5, dir: 1, offset: 72, speed: 5.0 },
  { color: '#f59e0b', laneZ: 12.5, dir: -1, offset: 108, speed: 5.8 },
  { color: '#7c3aed', laneZ: 10.5, dir: 1, offset: 144, speed: 5.2 },
] as const

function TrafficCar({ color, laneZ, dir, offset, speed }: { color: string; laneZ: number; dir: 1 | -1; offset: number; speed: number }) {
  const car = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (!car.current) return
    const cycle = (clock.elapsedTime + offset) % 180 // siklus 3 menit
    const dist = cycle * speed
    const x = dir === 1 ? -28 + dist : 28 - dist
    car.current.position.set(x, 0, laneZ)
    car.current.rotation.y = dir === 1 ? 0 : Math.PI
    car.current.visible = Math.abs(x) < 27
  })
  return (
    <group ref={car} position={[-28, 0, laneZ]}>
      <mesh position={[0, 0.42, 0]} castShadow><boxGeometry args={[2.4, 0.45, 1.2]}/><meshStandardMaterial color={color} roughness={0.35}/></mesh>
      <mesh position={[-0.1, 0.8, 0]} castShadow><boxGeometry args={[1.3, 0.42, 1.05]}/><meshStandardMaterial color="#e2e8f0" roughness={0.2}/></mesh>
      {[[-0.75, -0.6], [0.75, -0.6], [-0.75, 0.6], [0.75, 0.6]].map(([wx, wz], i) => (
        <mesh key={i} position={[wx, 0.2, wz]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.2, 0.2, 0.14, 12]}/><meshStandardMaterial color="#111827"/></mesh>
      ))}
    </group>
  )
}

const STUDENT_SHIRT_COLORS = ['#0f766e', '#2563eb', '#7c3aed', '#d97706', '#db2777'] as const

function StudentCharacter({
  item,
  index,
  placement,
  returnDesk,
  layout,
  floor,
  anchor,
  onDeparted,
}: {
  item: MahalabPermohonan
  index: number
  placement: Placement
  returnDesk: Vec3 | null
  layout: OfficeLayout
  floor: Floor
  anchor: (object: THREE.Object3D | null) => void
  onDeparted: (id: string) => void
}) {
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const leftLeg = useRef<THREE.Group>(null)
  const rightLeg = useRef<THREE.Group>(null)
  const leftArm = useRef<THREE.Group>(null)
  const rightArm = useRef<THREE.Group>(null)
  const curbPos: Vec3 = [ENTRANCE_X, 0, 9.6]
  const current = useRef<THREE.Vector3>(new THREE.Vector3(...curbPos))
  const path = useRef<Vec3[]>([])
  const stage = useRef<'active' | 'lift-enter' | 'lift-ride' | 'return-key' | 'wait-key' | 'leave-car' | 'gone'>('active')
  const waitTimer = useRef(0)
  const liftTarget = useRef<{ dest: Vec3; nextStage: 'active' | 'return-key' | 'leave-car' } | null>(null)
  const initialized = useRef(false)
  const targetKey = `${item.status}:${placement.position.join(',')}`
  const lastTargetKey = useRef('')
  const shirtColor = STUDENT_SHIRT_COLORS[index % STUDENT_SHIRT_COLORS.length]

  useEffect(() => {
    if (initialized.current && lastTargetKey.current === targetKey) return
    initialized.current = true
    lastTargetKey.current = targetKey
    const start: Vec3 = [current.current.x, current.current.y, current.current.z]
    if (item.status === 'selesai') {
      if (returnDesk && stage.current !== 'leave-car' && stage.current !== 'gone') {
        const dest: Vec3 = [returnDesk[0], 0, returnDesk[2] + 0.95]
        if (start[2] >= 15 && start[1] >= FLOOR_HEIGHT * 0.5) {
          liftTarget.current = { dest, nextStage: 'return-key' }
          stage.current = 'lift-enter'
          waitTimer.current = 0
          path.current = [[start[0], FLOOR_HEIGHT, 17.0], [10.72, FLOOR_HEIGHT, 17.0], [10.72, FLOOR_HEIGHT, 18.7]]
        } else {
          stage.current = 'return-key'
          waitTimer.current = 0
          path.current = start[2] >= 15
            ? [[start[0], 0, 17.0], [ENTRANCE_X, 0, 15.5], [ENTRANCE_X, 0, 9.6], ...walkPath3([ENTRANCE_X, 0, 9.6], dest, layout)]
            : walkPath3(start, dest, layout)
        }
      } else {
        stage.current = 'leave-car'
        path.current = walkPath3(start, curbPos, layout)
      }
    } else if (item.status === 'ditolak') {
      stage.current = 'leave-car'
      path.current = walkPath3(start, curbPos, layout)
    } else {
      const needsClassLift = placement.position[2] >= 15 && Math.abs(start[1] - placement.position[1]) > 0.5
      if (needsClassLift) {
        const fromY = start[1] >= FLOOR_HEIGHT * 0.5 ? FLOOR_HEIGHT : 0
        const toY = placement.position[1] >= FLOOR_HEIGHT * 0.5 ? FLOOR_HEIGHT : 0
        liftTarget.current = { dest: placement.position, nextStage: 'active' }
        stage.current = 'lift-enter'
        waitTimer.current = 0
        const zebra: Vec3[] = start[2] < 15 ? [[ENTRANCE_X, 0, 9.6], [ENTRANCE_X, 0, 15.5]] : []
        path.current = [...walkPath3(start, zebra[0] ?? [10.72, fromY, 17.4], layout), ...zebra, [10.72, fromY, 17.4], [10.72, fromY, 18.7]]
        void toY
      } else {
        stage.current = 'active'
        path.current = walkPath3(start, placement.position, layout)
      }
    }
  }, [targetKey, item.status, placement.position, returnDesk, layout])

  useFrame(({ clock }, delta) => {
    if (!group.current || stage.current === 'gone') return
    const dt = Math.min(delta, 0.1)
    let walking = false
    if (path.current.length > 0) {
      const next = path.current[0]
      const dx = next[0] - current.current.x
      const dy = next[1] - current.current.y
      const dz = next[2] - current.current.z
      const dist = Math.hypot(dx, dy, dz)
      const step = 2.4 * dt
      if (dist <= step) {
        current.current.set(next[0], next[1], next[2])
        path.current.shift()
      } else {
        current.current.x += (dx / dist) * step
        current.current.y += (dy / dist) * step
        current.current.z += (dz / dist) * step
        group.current.rotation.y = Math.atan2(dx, dz)
        walking = true
      }
    } else if (stage.current === 'lift-enter') {
      stage.current = 'lift-ride'
      waitTimer.current = 0
      group.current.rotation.y = Math.PI
    } else if (stage.current === 'lift-ride') {
      waitTimer.current += dt
      if (waitTimer.current >= 5.0 && liftTarget.current) {
        const dest = liftTarget.current.dest
        const toY = dest[1] >= FLOOR_HEIGHT * 0.5 ? FLOOR_HEIGHT : 0
        current.current.y = toY
        stage.current = liftTarget.current.nextStage
        liftTarget.current = null
        path.current = dest[2] >= 15
          ? [[10.72, toY, 17.0], [dest[0], toY, 17.0], [dest[0], toY, 18.0], dest]
          : [[10.72, toY, 17.4], [ENTRANCE_X, 0, 15.5], [ENTRANCE_X, 0, 9.6], ...walkPath3([ENTRANCE_X, 0, 9.6], dest, layout)]
      }
    } else if (stage.current === 'return-key') {
      stage.current = 'wait-key'
      waitTimer.current = 0
      group.current.rotation.y = Math.PI
    } else if (stage.current === 'wait-key') {
      waitTimer.current += dt
      group.current.rotation.y = Math.PI
      if (waitTimer.current >= 3.0) {
        stage.current = 'leave-car'
        path.current = walkPath3([current.current.x, current.current.y, current.current.z], curbPos, layout)
      }
    } else if (stage.current === 'leave-car') {
      stage.current = 'gone'
      group.current.visible = false
      onDeparted(item.id)
      return
    } else {
      group.current.rotation.y = placement.facing
    }
    group.current.position.copy(current.current)
    const agentFloor = floorOf(current.current.y)
    group.current.visible = agentFloor === floor || (floor > 1 && agentFloor === 1 && outdoors(current.current.x, current.current.z, layout))
    const swing = walking ? Math.sin(clock.elapsedTime * 10) * 0.45 : 0
    const arrived = !walking && path.current.length === 0 && stage.current === 'active'
    const seated = arrived && placement.seated
    if (body.current) {
      body.current.position.y = seated ? -0.06 : 0
    }
    if (leftLeg.current) leftLeg.current.rotation.x = seated ? -Math.PI / 2 : swing
    if (rightLeg.current) rightLeg.current.rotation.x = seated ? -Math.PI / 2 : -swing
    if (leftArm.current) leftArm.current.rotation.x = -swing * 0.8
    if (rightArm.current) rightArm.current.rotation.x = stage.current === 'wait-key' ? -0.9 : swing * 0.8
  })

  return (
    <group ref={group} position={curbPos}>
      <object3D ref={anchor} position={[0, 2.05, 0]}/>
      <group ref={body}>
        <group ref={leftLeg} position={[-0.1, 0.5, 0]}>
          <mesh position={[0, -0.25, 0]} castShadow><boxGeometry args={[0.16, 0.5, 0.16]}/><meshStandardMaterial color="#1e293b"/></mesh>
        </group>
        <group ref={rightLeg} position={[0.1, 0.5, 0]}>
          <mesh position={[0, -0.25, 0]} castShadow><boxGeometry args={[0.16, 0.5, 0.16]}/><meshStandardMaterial color="#1e293b"/></mesh>
        </group>
        <mesh position={[0, 0.78, 0]} castShadow><boxGeometry args={[0.42, 0.56, 0.24]}/><meshStandardMaterial color={shirtColor}/></mesh>
        <mesh position={[0, 0.8, -0.17]} castShadow><boxGeometry args={[0.3, 0.38, 0.12]}/><meshStandardMaterial color="#334155"/></mesh>
        <group ref={leftArm} position={[-0.28, 1.02, 0]}>
          <mesh position={[0, -0.24, 0]} castShadow><boxGeometry args={[0.13, 0.5, 0.14]}/><meshStandardMaterial color={shirtColor}/></mesh>
        </group>
        <group ref={rightArm} position={[0.28, 1.02, 0]}>
          <mesh position={[0, -0.24, 0]} castShadow><boxGeometry args={[0.13, 0.5, 0.14]}/><meshStandardMaterial color={shirtColor}/></mesh>
        </group>
        <mesh position={[0, 1.26, 0]} castShadow><boxGeometry args={[0.36, 0.36, 0.36]}/><meshStandardMaterial color="#f5d0b5"/></mesh>
        <mesh position={[0, 1.44, 0]} castShadow><boxGeometry args={[0.38, 0.1, 0.38]}/><meshStandardMaterial color="#1c1917"/></mesh>
        <mesh position={[-0.08, 1.28, 0.185]}><boxGeometry args={[0.05, 0.05, 0.01]}/><meshStandardMaterial color="#111827"/></mesh>
        <mesh position={[0.08, 1.28, 0.185]}><boxGeometry args={[0.05, 0.05, 0.01]}/><meshStandardMaterial color="#111827"/></mesh>
        <mesh position={[0, 1.18, 0.185]}><boxGeometry args={[0.1, 0.03, 0.01]}/><meshStandardMaterial color="#7c2d12"/></mesh>
        {item.status === 'disetujui' && (
          <mesh position={[0.32, 0.72, 0.14]} rotation={[-0.4, 0, 0]} castShadow>
            <boxGeometry args={[0.16, 0.22, 0.015]}/>
            <meshStandardMaterial color="#f8fafc"/>
          </mesh>
        )}
        {(item.status === 'checkin' || item.status === 'selesai') && (
          <mesh position={[0.32, 0.72, 0.12]} rotation={[0, 0, Math.PI / 4]} castShadow>
            <boxGeometry args={[0.04, 0.14, 0.02]}/>
            <meshStandardMaterial color="#facc15" metalness={0.7} roughness={0.2}/>
          </mesh>
        )}
      </group>
    </group>
  )
}

const FALLBACK_DOSEN = [
  'Darmawan Lahru Riatma',
  'Rifa Khoirunisa',
  'Ahmad Faisal Sani',
  'Yenny Febriana R. A.',
  'Prakoso Adi',
  'Fitriyah Zulfa',
  'Nur Azizul Haqimi',
]

const TAB_TOKEN_KEY = 'ruang_tab_token'
const handoffPromises = new Map<string, Promise<{ ok?: boolean; token?: string; user?: { id: string; nama: string; role: string } }>>()

function exchangeHandoffOnce(code: string) {
  let p = handoffPromises.get(code)
  if (!p) {
    p = fetch('/api/auth/exchange-handoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }).then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return (await res.json()) as { ok?: boolean; token?: string; user?: { id: string; nama: string; role: string } }
    })
    handoffPromises.set(code, p)
  }
  return p
}

export default function Office3D({ stations: _hermesStations, onSelect }: { stations: OfficeStation[]; onSelect: (station: OfficeStation, trigger: HTMLElement | null) => void }) {
  const anchors = useRef(new Map<string, THREE.Object3D>())
  const labels = useRef(new Map<string, HTMLElement>())
  const view = useRef<ViewHandle>(null)
  const [panMode, setPanMode] = useState(false)
  const [keyTarget, setKeyTarget] = useState<HTMLElement | null>(null)
  const theme = useThemeName()
  const [floor, setFloor] = useFloor()
  const [classroomFloor, setClassroomFloor] = useState<0 | 1 | 2>(0)
  const [authState, setAuthState] = useState<{
    status: 'loading' | 'authenticated' | 'unauthenticated' | 'error'
    user: { id: string; nama: string; role: string } | null
    error?: string
  }>({ status: 'loading', user: null })

  useEffect(() => {
    let alive = true
    const runAuth = async () => {
      try {
        const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : ''
        const ssoCode = new URLSearchParams(hashQuery).get('sso_code') ?? new URLSearchParams(window.location.search).get('sso_code')
        if (ssoCode) {
          const data = await exchangeHandoffOnce(ssoCode)
          if (data.ok && data.token && data.user) {
            console.info(`[SSO-DIAG] Office3D sso_code=PRESENT -> exchange-handoff role=${data.user.role}`)
            sessionStorage.setItem(TAB_TOKEN_KEY, data.token)
            const cleanHash = window.location.hash.split('?')[0] || '#/office'
            window.history.replaceState(null, '', cleanHash)
            if (alive) setAuthState({ status: 'authenticated', user: data.user })
          } else {
            if (alive) setAuthState({ status: 'unauthenticated', user: null })
          }
          return
        }

        const token = sessionStorage.getItem(TAB_TOKEN_KEY)
        if (!token) {
          if (alive) setAuthState({ status: 'unauthenticated', user: null })
          return
        }
        const r = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
        if (r.status === 401) {
          sessionStorage.removeItem(TAB_TOKEN_KEY)
          if (alive) setAuthState({ status: 'unauthenticated', user: null })
          return
        }
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const data = (await r.json()) as { authenticated?: boolean; user?: { id: string; nama: string; role: string } | null }
        if (!alive) return
        if (data.authenticated && data.user) {
          console.info(`[SSO-DIAG] Office3D sso_code=NONE -> sessionStorage token, /me role=${data.user.role}`)
          setAuthState({ status: 'authenticated', user: data.user })
        } else {
          sessionStorage.removeItem(TAB_TOKEN_KEY)
          setAuthState({ status: 'unauthenticated', user: null })
        }
      } catch {
        if (alive) setAuthState({ status: 'error', user: null, error: 'Gagal memeriksa sesi' })
      }
    }
    void runAuth()
    return () => { alive = false }
  }, [])

  const rawRole = authState.status === 'authenticated' ? authState.user?.role ?? 'mahasiswa' : 'mahasiswa'
  const userRole: 'super_admin' | 'dosen' | 'satpam' | 'mahasiswa' =
    rawRole === 'super_admin' ? 'super_admin'
      : rawRole === 'satpam' ? 'satpam'
        : rawRole === 'dosen' || rawRole === 'dosen_pembimbing' ? 'dosen'
          : 'mahasiswa'
  const [previewRole, setPreviewRole] = useState<'super_admin' | 'dosen' | 'satpam' | 'mahasiswa'>('super_admin')
  const activeRole = authState.status !== 'authenticated' ? 'mahasiswa' : userRole === 'super_admin' ? previewRole : userRole
  const canUseFpv = authState.status === 'authenticated' && activeRole === 'super_admin'
  useEffect(() => {
    document.body.classList.toggle('role-mahasiswa', activeRole === 'mahasiswa')
    return () => { document.body.classList.remove('role-mahasiswa') }
  }, [activeRole])
  const [fpv, setFpv] = useState(false)

  const handleLogout = () => {
    const token = sessionStorage.getItem('ruang_tab_token')
    sessionStorage.removeItem('ruang_tab_token')
    void fetch('/api/auth/logout', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }).finally(() => {
      setFpv(false)
      setFpvActivity(null)
      setAuthState({ status: 'unauthenticated', user: null })
    })
  }
  const [fpvActivity, setFpvActivity] = useState<'desk' | 'sofa' | null>(null)
  const myId = useMemo(() => Math.random().toString(36).slice(2, 10), [])
  const [tvChannel, setTvChannel] = useState<'menu' | 'music' | 'cartoon' | 'off'>('menu')
  const [tvOwner, setTvOwner] = useState<string | null>(null)
  const [tvTexture, setTvTexture] = useState<THREE.VideoTexture | null>(null)
  const [wardrobeOpen, setWardrobeOpen] = useState<[boolean, boolean]>([false, false])
  const [liftDoorOpen, setLiftDoorOpen] = useState<[boolean, boolean]>([false, false])
  const [npcOnSofa, setNpcOnSofa] = useState(false)
  const [remoteOnSofa, setRemoteOnSofa] = useState(false)
  useEffect(() => { setTvTexture(null); setNpcOnSofa(false); setRemoteOnSofa(false); setTvOwner(null) }, [floor])
  const menuTexture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 280
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#0f172a'
      ctx.fillRect(0, 0, 512, 280)
      const drawTile = (x: number, color: string, icon: string, label: string) => {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.roundRect(x, 65, 160, 150, 22)
        ctx.fill()
        ctx.font = '56px sans-serif'
        ctx.textAlign = 'center'
        ctx.fillStyle = '#ffffff'
        ctx.fillText(icon, x + 80, 145)
        ctx.font = 'bold 24px sans-serif'
        ctx.fillText(label, x + 80, 192)
      }
      drawTile(66, '#0284c7', '🎵', 'Musik')
      drawTile(286, '#d97706', '🎬', 'Kartun')
    }
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }, [])
  const playerPos = useRef(new THREE.Vector3(ENTRANCE_X, 0, 6.4))
  const [sleepMode, setSleepMode] = useStoredFlag(SLEEP_KEY)
  const now = useClock(2000)
  // Idle agents wander between the lounge, the game room, the pantry, the street food and
  // lantai 2 (decorative only), spread so no two share a spot. With sleep mode on, every idle
  // agent goes to bed upstairs instead.
  const [seatedGuards, setSeatedGuards] = useState<Record<string, boolean>>({})
  const [mahalabStudents, setMahalabStudents] = useState<MahalabPermohonan[]>([])
  const [mahalabDosen, setMahalabDosen] = useState<string[]>([])
  const [mahalabStaff, setMahalabStaff] = useState<{ name?: string; role?: string; online?: boolean }[]>([])
  const departedIds = useRef(new Set<string>())
  useEffect(() => {
    let alive = true
    const load = () => {
      void fetch('/api/mahalab').then((r) => r.json()).then((d: { connected?: boolean; permohonan?: MahalabPermohonan[]; verifikators?: { name?: string }[]; staff?: { name?: string; role?: string; online?: boolean }[] }) => {
        if (!alive || !d.connected) return
        if (Array.isArray(d.staff)) setMahalabStaff(d.staff)
        if (Array.isArray(d.verifikators) && d.verifikators.length > 0) {
          setMahalabDosen(d.verifikators.map((v) => v.name).filter((n): n is string => Boolean(n)).slice(0, 7))
        }
        if (!Array.isArray(d.permohonan)) return
        const list = d.permohonan
        const byId = new Map(list.map((p) => [p.id, p]))
        setMahalabStudents((prev) => {
          const next: MahalabPermohonan[] = []
          const seen = new Set<string>()
          for (const existing of prev) {
            if (departedIds.current.has(existing.id)) continue
            const fresh = byId.get(existing.id)
            if (fresh) {
              next.push(fresh)
              seen.add(fresh.id)
            }
          }
          for (const p of list) {
            if (next.length >= 10) break
            if (seen.has(p.id) || departedIds.current.has(p.id)) continue
            if (isWaitingStatus(p.status) || p.status === 'disetujui' || p.status === 'checkin') {
              next.push(p)
              seen.add(p.id)
            }
          }
          return next
        })
      }).catch(() => {})
    }
    load()
    const timer = setInterval(load, 5000)
    return () => { alive = false; clearInterval(timer) }
  }, [])

  const stations = useMemo<OfficeStation[]>(() => {
    const names = Array.from({ length: 7 }, (_, i) => mahalabDosen[i] ?? FALLBACK_DOSEN[i])
    const slot = Math.floor(now / 60_000)
    return names.map((name, i) => {
      const staffMatch = mahalabStaff.find((s) => (s.name ?? '').toLowerCase() === name.toLowerCase())
      const isOnline = staffMatch ? Boolean(staffMatch.online) : false
      const isWorking = isOnline || (slot + i) % 3 === 0
      return {
        id: `dosen-${i + 1}`,
        name,
        role: isOnline ? 'Dosen · ONLINE' : 'Dosen · OFFLINE',
        seat: i + 1,
        room: isWorking ? 'Workspace' : 'Lounge',
        roomPosition: 'desk',
        state: isOnline ? 'Working' : isWorking ? 'Working' : 'Idle',
        activity: isOnline ? 'Online · Siap ACC' : isWorking ? 'Verifikasi Izin Lab' : undefined,
        privacy: 'public',
        currentTask: null,
        recentActivity: [],
        provenance: { source: 'mahalab' },
        freshness: 'live',
      } as unknown as OfficeStation
    })
  }, [mahalabDosen, mahalabStaff, now])

  const layout = useMemo(() => createLayout(stations.length), [stations.length])

  const idleSeats = stations.filter((station) => station.state === 'Idle' && station.room === 'Lounge').map((station) => station.seat)
  const plan = idlePlan([...idleSeats, 100, 101, 102, 103], now, layout, sleepMode ? idleSeats : [])
  const guards = useMemo(() => {
    const satpamStaff = mahalabStaff.filter((s) => (s.role ?? '').toLowerCase() === 'satpam')
    return GUARD_IDS.map((id, index) => {
      const staffMatch = satpamStaff[index]
      const online = staffMatch ? Boolean(staffMatch.online) : false
      return {
        id,
        name: staffMatch?.name || `Satpam ${index + 1}`,
        online,
        deskIndex: index % layout.desks.length,
        ...guardAssignment(index, now, layout, plan),
      }
    })
  }, [now, layout, plan, mahalabStaff])
  const activeGuardDesk = useMemo(() => {
    const active = guards.find((g) => g.online && g.duty === 'Laporan di Kantor L1' && seatedGuards[g.id])
    return active ? layout.desks[active.deskIndex] : null
  }, [guards, seatedGuards, layout.desks])
  const activeDosenDesk = useMemo(() => {
    const dosen = stations.find((s) => s.room === 'Workspace' && s.roomPosition !== 'meeting-area' && s.state !== 'Idle' && s.state !== 'Offline')
    if (!dosen) return null
    return layout.desks[(dosen.seat - 1) % layout.desks.length] ?? null
  }, [stations, layout.desks])
  // Priority: Floor 2 first (starting from room beside lift: x = 8, 4, 0, -4, -8), then Floor 1, checking tgl+jam overlap
  const ROOM_ORDER = [4, 3, 2, 1, 0] as const
  const allocatedSlots = useMemo(() => {
    const bySlot: MahalabPermohonan[][] = Array.from({ length: 10 }, () => [])
    return mahalabStudents.map((st, idx) => {
      let chosen = idx % 10
      for (let s = 0; s < 10; s++) {
        if (!bySlot[s].some((other) => schedulesOverlap(st, other))) {
          chosen = s
          break
        }
      }
      bySlot[chosen].push(st)
      return chosen
    })
  }, [mahalabStudents])
  const roomNames = useMemo(() => {
    const names = Array.from({ length: 10 }, (_, idx) => CLASSROOMS[idx % 5].name)
    mahalabStudents.forEach((st, idx) => {
      const slot = allocatedSlots[idx] ?? (idx % 10)
      const classIdx = ROOM_ORDER[slot % 5]
      const envIdx = slot < 5 ? 5 + classIdx : classIdx
      if (st.ruang) names[envIdx] = st.ruang
    })
    return names
  }, [mahalabStudents, allocatedSlots])
  const roomUsed = useMemo(() => {
    const used = Array.from({ length: 10 }, () => false)
    mahalabStudents.forEach((st, idx) => {
      const slot = allocatedSlots[idx] ?? (idx % 10)
      const classIdx = ROOM_ORDER[slot % 5]
      const envIdx = slot < 5 ? 5 + classIdx : classIdx
      if (st.status === 'checkin') used[envIdx] = true
    })
    return used
  }, [mahalabStudents, allocatedSlots])
  const studentPlacement = (item: MahalabPermohonan, idx: number): { placement: Placement; statusLabel: string } => {
    const slot = allocatedSlots[idx] ?? (idx % 10)
    const classIdx = ROOM_ORDER[slot % 5]
    const room = CLASSROOMS[classIdx]
    const roomY = slot < 5 ? FLOOR_HEIGHT : 0
    const envIdx = slot < 5 ? 5 + classIdx : classIdx
    const roomLabel = roomNames[envIdx]
    const waitActivity = (Math.floor(now / 20_000) + idx) % 3
    const sofaX = 4 + (idx % 2 === 0 ? -0.5 : 0.5)
    if (isWaitingStatus(item.status)) {
      if (activeDosenDesk) {
        return { placement: { position: [activeDosenDesk[0], FLOOR_HEIGHT, activeDosenDesk[2] + 0.95], facing: Math.PI, seated: false }, statusLabel: 'Serahkan Surat ke Dosen' }
      }
      if (waitActivity === 1) return { placement: { position: [12.2, FLOOR_HEIGHT, -3.3], facing: 0, seated: false }, statusLabel: 'Main Arcade (L2)' }
      if (waitActivity === 2) return { placement: { position: [13.4, FLOOR_HEIGHT, 0.2], facing: Math.PI, seated: false }, statusLabel: 'Main Pingpong (L2)' }
      return { placement: { position: [sofaX, FLOOR_HEIGHT, -1.8], facing: Math.PI, seated: true }, statusLabel: 'Menunggu Dosen di Lounge L2' }
    }
    if (item.status === 'disetujui') {
      if (activeGuardDesk) {
        return { placement: { position: [activeGuardDesk[0], 0, activeGuardDesk[2] + 0.95], facing: Math.PI, seated: false }, statusLabel: 'Ambil Kunci di Satpam' }
      }
      if (waitActivity === 1) return { placement: { position: [12.2, 0, -3.3], facing: 0, seated: false }, statusLabel: 'Main Arcade (T1)' }
      if (waitActivity === 2) return { placement: { position: [13.4, 0, 0.2], facing: Math.PI, seated: false }, statusLabel: 'Main Pingpong (T1)' }
      return { placement: { position: [sofaX, 0, -1.8], facing: Math.PI, seated: true }, statusLabel: 'Menunggu Satpam di T1' }
    }
    if (item.status === 'checkin') {
      return { placement: { position: [room.centerX, roomY, room.z - 0.78], facing: 0, seated: true }, statusLabel: `Di ${roomLabel} (${slot < 5 ? 'L2' : 'L1'})` }
    }
    if (item.status === 'selesai') {
      return { placement: { position: [ENTRANCE_X, 0, 9.6], facing: 0, seated: false }, statusLabel: 'Kembalikan Kunci & Pulang' }
    }
    return { placement: { position: [ENTRANCE_X, 0, 9.6], facing: 0, seated: false }, statusLabel: 'Ditolak · Pulang' }
  }
  const wandering = (station: OfficeStation) => station.state === 'Idle' && station.room === 'Lounge' ? plan.get(station.seat) : undefined
  // Agents at the meeting table take the next free place around it.
  const meetingOrder = stations.filter((station) => station.roomPosition === 'meeting-area').map((station) => station.id)
  const placement = (station: OfficeStation): Placement => {
    const idle = wandering(station)
    if (idle) return idle.placement
    const base = placementFor(station, layout, Math.max(0, meetingOrder.indexOf(station.id)))
    if (station.room !== 'Lounge' && station.roomPosition !== 'meeting-area') {
      return { ...base, position: [base.position[0], FLOOR_HEIGHT, base.position[2]] }
    }
    return base
  }
  const visibleStudents = useMemo(() => {
    if (authState.status !== 'authenticated' || !authState.user) return []
    const u = authState.user
    const uName = u.nama.toLowerCase().trim()
    const uId = u.id.toLowerCase().trim()
    if (activeRole === 'super_admin') return mahalabStudents
    if (activeRole === 'mahasiswa') {
      return mahalabStudents.filter((p) =>
        (p.nim && p.nim.toLowerCase().trim() === uId) ||
        p.id.toLowerCase().trim() === uId ||
        p.nama.toLowerCase().trim() === uName
      )
    }
    if (activeRole === 'dosen') {
      return mahalabStudents.filter((p) => {
        const dp = (p.dosenPembimbing ?? '').toLowerCase()
        const vf = (p.verifikator ?? '').toLowerCase()
        return dp.includes(uName) || vf.includes(uName)
      })
    }
    return mahalabStudents.filter((p) => p.status === 'disetujui' || p.status === 'checkin' || p.status === 'selesai')
  }, [authState, activeRole, mahalabStudents])

  const hasActiveStudentRequest = activeRole === 'mahasiswa' && visibleStudents.some((p) => isWaitingStatus(p.status) || p.status === 'disetujui' || p.status === 'checkin')
  const visibleStations = activeRole === 'super_admin' || activeRole === 'dosen' || hasActiveStudentRequest ? stations : []
  const visibleGuards = activeRole === 'super_admin' || activeRole === 'satpam' || activeRole === 'dosen' || hasActiveStudentRequest ? guards : []

  const floorCount = (value: Floor) => visibleStations.filter((station) => floorOf(placement(station).position) === value).length
  const occupiedSeats = new Set(stations.filter((station) => station.room === 'Workspace' && station.roomPosition !== 'meeting-area' && station.state !== 'Offline').map((station) => station.seat))
  return <div className="office-3d" ref={setKeyTarget} tabIndex={0} role="region" aria-label="3D office. Drag to rotate, right-drag or two fingers to pan, scroll to zoom, arrow keys pan when focused. Page Up and Page Down change floors." onKeyDown={(event) => {
    if (event.key === 'PageUp' || event.key === 'PageDown') { event.preventDefault(); setFloor(event.key === 'PageUp' ? Math.min(3, floor + 1) as Floor : Math.max(1, floor - 1) as Floor) }
  }}>
    <Canvas shadows dpr={[1, 2]} camera={{ position: [-3, 13, 16], fov: 40, near: 0.5, far: 150 }} gl={{ antialias: true }}>
      <Lighting theme={theme}/>
      <SkyCycle dark={theme === 'dark'}/>
      <Environment night={theme === 'dark'} layout={layout} floor={floor} classroomFloor={classroomFloor} wardrobeOpen={wardrobeOpen} liftDoorOpen={liftDoorOpen} roomNames={roomNames} roomUsed={roomUsed} tvTexture={fpv && fpvActivity === 'sofa' && tvChannel === 'menu' ? menuTexture : tvTexture} onTvClick={(uvX) => {
        if (!(fpv && fpvActivity === 'sofa')) return
        if (tvOwner !== null && tvOwner !== myId) return
        const next = tvChannel === 'menu' ? (uvX < 0.5 ? 'music' : 'cartoon') : 'menu'
        setTvChannel(next)
        void fetch('/api/multiplayer/tv', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ floor, channel: next, playerId: myId }) }).catch(() => {})
      }}/>
      <WardrobeWatcher anchors={anchors} floor={floor} minX={layout.building.minX} onChange={setWardrobeOpen}/>
      <RemotePlayers myId={myId} floor={floor} fpv={fpv} playerPos={playerPos} onRemoteTv={setTvChannel} onRemoteSofa={setRemoteOnSofa} onRemoteOwner={setTvOwner}/>
      <NpcSofaWatcher anchors={anchors} floor={floor} onChange={setNpcOnSofa}/>
      {((fpv && fpvActivity === 'sofa' && (tvChannel === 'music' || tvChannel === 'cartoon')) || (remoteOnSofa && (tvChannel === 'music' || tvChannel === 'cartoon')) || npcOnSofa) && <TvVideoController key={floor} src={(tvChannel === 'music' || tvChannel === 'cartoon') ? (tvChannel === 'cartoon' ? '/tv-terbaru/kartun/kartun_30menit.mp4' : '/tv-terbaru/musik/tv_30menit.mp4') : (Math.floor(now / 30000) % 2 === 0 ? '/tv-terbaru/musik/tv_30menit.mp4' : '/tv-terbaru/kartun/kartun_30menit.mp4')} muted={!(fpv && fpvActivity === 'sofa')} onTexture={setTvTexture}/>}
      <AutomaticDoor anchors={anchors} z={layout.building.maxZ} playerPos={playerPos}/>
      {CLASSROOMS.map((room) => <ClassroomDoor key={`door-${room.name}`} x={room.centerX} z={18.0} anchors={anchors} playerPos={playerPos}/>)}
      {classroomFloor !== 1 && CLASSROOMS.map((room) => <ClassroomDoor key={`door2-${room.name}`} x={room.centerX} y={FLOOR_HEIGHT} z={18.0} anchors={anchors} playerPos={playerPos}/>)}
      {CLASSROOMS.map((room) => <WorkDesk key={room.name} position={[room.centerX, 0, room.z]} active={false} withChair/>)}
      {classroomFloor !== 1 && CLASSROOMS.map((room) => <WorkDesk key={`l2-${room.name}`} position={[room.centerX, FLOOR_HEIGHT, room.z]} active={false} withChair/>)}
      {floor === 1 && layout.desks.map((position, index) => <WorkDesk key={index} position={position} active={occupiedSeats.has(index + 1) || guards.some((g) => g.deskIndex === index && seatedGuards[g.id]) || (fpvActivity === 'desk' && Math.hypot(playerPos.current.x - position[0], playerPos.current.z - (position[2] + 0.6)) < 1.5)} withChair/>)}
      {floor === 2 && layout.desks.map(([x, , z], index) => <WorkDesk key={index} position={[x, FLOOR_HEIGHT, z]} active={occupiedSeats.has(index + 1) || (fpvActivity === 'desk' && Math.hypot(playerPos.current.x - x, playerPos.current.z - (z + 0.6)) < 1.5)} withChair/>)}
      {floor === 2 && [-2, -4.6, -7.2, -9.8].map((x) => <WorkDesk key={`extra-front-${x}`} position={[x, FLOOR_HEIGHT, 1.8]} active={fpvActivity === 'desk' && Math.hypot(playerPos.current.x - x, playerPos.current.z - 2.45) < 1.5} withChair/>)}
      {floor === 2 && <WorkDesk key="extra-mid-fill" position={[-9.8, FLOOR_HEIGHT, -1]} active={fpvActivity === 'desk' && Math.hypot(playerPos.current.x - (-9.8), playerPos.current.z - (-0.35)) < 1.5} withChair/>}
      {floor === 2 && [-12.4, -15.0].flatMap((x) => [-3.5, -1, 1.8].filter((z) => !(x === -15.0 && z === -1)).map((z) => <WorkDesk key={`extra-left-${x}-${z}`} position={[x, FLOOR_HEIGHT, z]} active={fpvActivity === 'desk' && Math.hypot(playerPos.current.x - x, playerPos.current.z - (z + 0.65)) < 1.5} withChair/>))}
      {visibleStations.map((station) => <Character key={station.id} station={station} placement={placement(station)} layout={layout} floor={floor} onSelect={onSelect} anchor={register(anchors, `agent-${station.id}`)}/>)}
      {visibleGuards.map((guard) => <GuardCharacter key={guard.id} guardId={guard.id} isAtDesk={guard.duty === 'Laporan di Kantor L1'} onDeskSeated={(seated) => setSeatedGuards((prev) => prev[guard.id] === seated ? prev : { ...prev, [guard.id]: seated })} placement={guard.placement} layout={layout} floor={floor} anchor={register(anchors, `agent-${guard.id}`)}/>)}
      {TRAFFIC_CARS.map((c, i) => <TrafficCar key={i} {...c}/>)}
      {visibleStudents.map((item, idx) => {
        const sp = studentPlacement(item, idx)
        return <StudentCharacter key={`mhs-${item.id}`} item={item} index={idx} placement={sp.placement} returnDesk={activeGuardDesk ?? layout.desks[0]} layout={layout} floor={floor} anchor={register(anchors, `agent-mhs-${item.id}`)} onDeparted={(id) => {
          departedIds.current.add(id)
          setMahalabStudents((prev) => prev.filter((p) => p.id !== id))
        }}/>
      })}
      <LabelProjector anchors={anchors} labels={labels}/>
      {fpv ? <FirstPersonController layout={layout} floor={floor} onFloorChange={setFloor} playerPos={playerPos} onActivity={setFpvActivity} playerId={myId} onLiftDoorChange={setLiftDoorOpen}/> : <Controls key={layout.deskCount} ref={view} panMode={panMode} keyTarget={keyTarget} layout={layout} elevation={(floor - 1) * FLOOR_HEIGHT}/>}
    </Canvas>
    <div className="office-3d-labels">
      {visibleStations.map((station) => {
        const badge = officeStateBadge(station.state)
        const busy = ['Working', 'Reviewing', 'Collaborating'].includes(station.state)
        const idle = wandering(station)
        return <button key={station.id} ref={register(labels, `agent-${station.id}`)} type="button" className={`agent-tag-3d state-${station.state.toLowerCase()}`} onClick={(event) => onSelect(station, event.currentTarget)} aria-label={`${station.name}. ${station.state}.${station.activity ? ` ${station.activity}.` : ''}${idle ? ` ${idle.placement.label ?? idle.stop.label}.` : ''} Open station details.`}>
          {busy && station.activity && <span className="speech speech-3d">{station.activity}</span>}
          {idle && <span className={`speech speech-3d speech-idle${idle.placement.pose === 'lie' ? ' speech-sleep' : ''}`}>{idle.placement.pose === 'lie' ? '💤 ' : ''}{idle.placement.label ?? idle.stop.label}</span>}
          <span className="agent-tag-row"><span className="pixel-station-name">{station.privacy === 'locked' ? '🔒 ' : ''}{station.name}</span><span className={`badge ${badge.tone}`}>{station.state === 'Idle' ? 'Idle' : station.state}</span></span>
        </button>
      })}
      {visibleGuards.map((guard) => (
        <div key={guard.id} ref={register(labels, `agent-${guard.id}`)} className="agent-tag-3d state-working" style={{ pointerEvents: 'none' }}>
          <span className="speech speech-3d">🛡️ {guard.duty}</span>
          <span className="agent-tag-row"><span className="pixel-station-name">{guard.name}</span><span className="badge info">Satpam</span></span>
        </div>
      ))}
      {visibleStudents.map((item, idx) => {
        const sp = studentPlacement(item, idx)
        return (
          <div key={`mhs-${item.id}`} ref={register(labels, `agent-mhs-${item.id}`)} className="agent-tag-3d state-working" style={{ pointerEvents: 'none' }}>
            <span className="speech speech-3d">🎓 {sp.statusLabel}</span>
            <span className="agent-tag-row"><span className="pixel-station-name">{item.nama}</span><span className="badge ok">Mahasiswa</span></span>
          </div>
        )
      })}
    </div>
    <div className="office-3d-floors" role="group" aria-label="Floors">
      {canUseFpv && <button type="button" className={`office-3d-btn${fpv ? ' is-active' : ''}`} onClick={() => { setFpv((v) => !v); setFpvActivity(null) }} title="Toggle First-Person View (WASD + drag mouse)">
        {fpv ? 'Kamera Atas' : 'Jalan (FPV)'}
      </button>}
      {FLOORS.map((item) => <button key={item.floor} type="button" className={floor === item.floor && classroomFloor === 0 ? 'active' : ''} aria-pressed={floor === item.floor && classroomFloor === 0} onClick={() => { setClassroomFloor(0); if (fpv) { playerPos.current.y = (item.floor - 1) * FLOOR_HEIGHT; if (item.floor >= 2 && playerPos.current.z > layout.building.maxZ - 0.5) playerPos.current.z = layout.building.maxZ - 1.2 } setFloor(item.floor) }} title={`${item.title} (Page ${item.floor === 2 ? 'Up' : 'Down'})`}>
        <b>{item.floor}</b><span>{item.label}</span><small>{floorCount(item.floor)}</small>
      </button>)}
      {([1, 2] as const).map((lvl) => (
        <button key={`kelas-${lvl}`} type="button" className={classroomFloor === lvl ? 'active' : ''} aria-pressed={classroomFloor === lvl} onClick={() => { setFpv(false); setFloor(1); setClassroomFloor(lvl); setTimeout(() => view.current?.focusClassroom(lvl), 50) }} title={`Arahkan kamera ke Kelas Lantai ${lvl}`}>
          <b>🏫</b><span>Kelas {lvl}</span>
        </button>
      ))}
    </div>
    <div style={{ position: 'absolute', top: 12, left: 12, zIndex: 20, display: 'flex', alignItems: 'center', gap: 6 }}>
      {authState.status === 'loading' && <span style={{ fontSize: 12, color: '#94a3b8' }}>Memeriksa sesi…</span>}
      {authState.status === 'error' && <span style={{ fontSize: 12, color: '#f87171' }}>{authState.error}</span>}
      {authState.status === 'unauthenticated' && <span style={{ fontSize: 12, color: '#fbbf24' }}>Belum login · Mode lihat</span>}
      {authState.status === 'authenticated' && authState.user && (
        <>
          <span style={{ fontSize: 12, color: '#e2e8f0', padding: '4px 8px', background: '#0f172a', border: '1px solid #334155', borderRadius: 6 }}>
            {authState.user.nama} ({authState.user.role})
          </span>
          <button type="button" onClick={handleLogout} title="Keluar dari sesi SSO" style={{ background: '#1e293b', color: '#f8fafc', border: '1px solid #334155', borderRadius: 6, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}>Keluar</button>
        </>
      )}
      {authState.status === 'authenticated' && userRole === 'super_admin' && (
        <select
          aria-label="Preview Role"
          value={previewRole}
          onChange={(e) => {
            const next = e.target.value as 'super_admin' | 'dosen' | 'satpam' | 'mahasiswa'
            setPreviewRole(next)
            if (next === 'mahasiswa') { setFpv(false); setFpvActivity(null) }
          }}
          style={{ background: '#0f172a', color: '#f8fafc', border: '1px solid #334155', borderRadius: 6, padding: '4px 8px', fontSize: 12 }}
        >
          <option value="super_admin">👑 Super Admin</option>
          <option value="dosen">👨‍🏫 Dosen</option>
          <option value="satpam">🛡️ Satpam</option>
          <option value="mahasiswa">🎓 Mahasiswa</option>
        </select>
      )}
    </div>
    <div className="office-3d-tools">
      {authState.status === 'authenticated' && activeRole !== 'mahasiswa' && <>
        <button type="button" className={sleepMode ? 'active sleep' : ''} aria-pressed={sleepMode} onClick={() => { setSleepMode(!sleepMode); if (!sleepMode && idleSeats.length > 0) setFloor(2) }} title="Send every idle agent to bed on lantai 2">💤 Tidur</button>
        <button type="button" className={panMode ? 'active' : ''} aria-pressed={panMode} onClick={() => setPanMode((value) => !value)} title="Drag moves the view instead of rotating it">✥ Geser</button>
        <button type="button" onClick={() => view.current?.reset()} title="Back to the starting view">↺ Reset view</button>
      </>}
    </div>
  </div>
}
