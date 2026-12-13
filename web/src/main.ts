import { createApp } from 'vue';
import App from './App.vue';
import { boot, connectEvents } from './store.ts';
import './styles.css';

createApp(App).mount('#app');
connectEvents();
void boot();
