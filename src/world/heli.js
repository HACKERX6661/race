// Broadcast helicopter — the TV chopper that films the race. It is NOT a player vehicle:
// it is a camera rig/spectator model that the race camera director flies for pre-race aerial
// establishing shots, the final-lap cut and the post-finish highlight orbit.
import * as THREE from 'three';

export class BroadcastHeli {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'broadcast-heli';
    this.rotorAngle = 0;
    this.tailAngle = 0;
    this.blades = [];
    this.visible = false;

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x14181f, metalness: 0.62, roughness: 0.34, envMapIntensity: 1.1 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0xf5a623, metalness: 0.4, roughness: 0.4, envMapIntensity: 1.0 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0a1220, metalness: 0.9, roughness: 0.06, envMapIntensity: 1.8, transparent: true, opacity: 0.92 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0b0d11, metalness: 0.5, roughness: 0.5 });

    // Fuselage: stretched capsule-style cabin with a tapered nose (local forward = -z, matching cars)
    const cabin = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), bodyMat);
    cabin.scale.set(0.95, 0.9, 1.75);
    this.group.add(cabin);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.78, 18, 12), glassMat);
    nose.scale.set(0.92, 0.82, 1.25);
    nose.position.set(0, -0.02, -1.25);
    this.group.add(nose);
    // Stripe along the flank
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.14, 1.9), accentMat);
    stripe.position.set(0, -0.18, 0.25);
    this.group.add(stripe);

    // Tail boom + fin + stabiliser
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.34, 4.4, 12), bodyMat);
    boom.rotation.x = Math.PI / 2 - 0.08;
    boom.position.set(0, 0.28, 3.15);
    this.group.add(boom);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.75), accentMat);
    fin.position.set(0, 0.72, 5.15);
    fin.rotation.x = -0.28;
    this.group.add(fin);
    const stab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.07, 0.42), bodyMat);
    stab.position.set(0, 0.3, 4.8);
    this.group.add(stab);

    // Main rotor mast + 4 blades + blur disc
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.42, 10), darkMat);
    mast.position.set(0, 1.0, 0);
    this.group.add(mast);
    const hub = new THREE.Group();
    hub.position.set(0, 1.22, 0);
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 5.4), darkMat);
      blade.position.z = 2.75;
      const arm = new THREE.Group();
      arm.rotation.y = (i / 4) * Math.PI * 2;
      arm.add(blade);
      hub.add(arm);
    }
    this.rotor = hub;
    this.group.add(hub);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(5.6, 40),
      new THREE.MeshBasicMaterial({ color: 0x9fb4cc, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(0, 1.24, 0);
    this.group.add(disc);

    // Tail rotor (vertical disc, spins around X)
    const tailHub = new THREE.Group();
    tailHub.position.set(0.24, 0.74, 5.3);
    for (let i = 0; i < 2; i++) {
      const tb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.25, 0.16), darkMat);
      tb.position.y = 0.62;
      const arm = new THREE.Group();
      arm.rotation.x = (i / 2) * Math.PI;
      arm.add(tb);
      tailHub.add(arm);
    }
    this.tailRotor = tailHub;
    this.group.add(tailHub);

    // Skids
    for (const sx of [-0.78, 0.78]) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 3.0, 8), darkMat);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(sx, -1.28, -0.15);
      this.group.add(skid);
      for (const sz of [-0.9, 0.7]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.72, 8), darkMat);
        strut.position.set(sx * 0.86, -0.95, sz);
        strut.rotation.z = sx > 0 ? 0.26 : -0.26;
        this.group.add(strut);
      }
    }

    // Nav lights: red (left), green (right), white strobe on the tail
    const nav = (color, x, y, z) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      m.position.set(x, y, z);
      this.group.add(m);
      return m;
    };
    this.navL = nav(0xff2a2a, -1.02, 0.1, -0.4);
    this.navR = nav(0x1dff6a, 1.02, 0.1, -0.4);
    this.strobe = nav(0xffffff, 0, 1.2, 5.5);

    // Camera gimbal ball under the nose + searchlight cone
    const gimbal = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), darkMat);
    gimbal.position.set(0, -0.86, -1.15);
    this.group.add(gimbal);
    this.spot = new THREE.Mesh(
      new THREE.ConeGeometry(1.5, 16, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xdff0ff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }),
    );
    this.spot.position.set(0, -6.4, -6.4);
    this.spot.rotation.x = -0.62;
    this.group.add(this.spot);

    this.group.visible = false;
    scene.add(this.group);
  }

  /** Position the chopper at `pos` looking at `focus`; call every frame while it is on camera. */
  fly(dt, time, pos, focus) {
    this.group.visible = true;
    this.group.position.copy(pos);
    this.group.lookAt(focus.x, focus.y + 0.5, focus.z);
    // Bank slightly into the orbit
    this.group.rotation.z = Math.sin(time * 0.9) * 0.09;
    this.rotorAngle += dt * 26;
    this.tailAngle += dt * 40;
    this.rotor.rotation.y = this.rotorAngle;
    this.tailRotor.rotation.x = this.tailAngle;
    // Strobe flash
    if (this.strobe) this.strobe.material.color.setHex(Math.sin(time * 9) > 0.6 ? 0xffffff : 0x555555);
  }

  hide() {
    this.group.visible = false;
  }

  dispose() {
    if (this.group.parent) this.group.parent.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }
}
