import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { startRouter } from './lib/router.svelte';
import { startLifecycle } from './lib/session.svelte';
import { applySettings } from './lib/settings.svelte';

applySettings();
startRouter();
startLifecycle();
mount(App, { target: document.getElementById('app')! });
