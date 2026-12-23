import { render } from 'preact';
import { App } from './ui/app.tsx';
import './ui/base.css';
import './ui/editor.css';
import './ui/preview.css';

render(<App />, document.getElementById('app')!);
