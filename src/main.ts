import './styles.css';
import { GameApp } from './app/GameApp.ts';
import { createSimulationEngine } from './sim/index.ts';

const root = document.getElementById('app');
if (root) {
  const app = new GameApp(root, createSimulationEngine);
  app.start();
}
