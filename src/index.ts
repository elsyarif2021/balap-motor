import * as xb from 'xrblocks';
import { MotoGPGame } from './MotoGPGame';

document.addEventListener('DOMContentLoaded', () => {
  const options = new xb.Options();
  options.setAppTitle('MOTO GP: ULTIMATE RACING 4K');
  options.setAppDescription(
    'AAA 3D Motorcycle Racing Simulator with 20 Superbikes, 12 Circuits, Dynamic Weather, and 360° Garage.'
  );
  // Let our bespoke Game Shell & live 3D garage showcase render immediately full-bleed
  options.xrButton.enabled = false;
  options.reticles.enabled = false;
  options.camera.near = 0.08;
  options.camera.far = 2600;

  xb.add(new MotoGPGame());
  void xb.init(options);
});
