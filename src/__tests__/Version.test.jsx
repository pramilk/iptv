// @vitest-environment jsdom
import React from 'react';
import fs from 'fs';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Settings from '../components/Settings.jsx';

describe('app version', () => {
  it('Settings shows the version from package.json', () => {
    const v = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
    render(<Settings onClose={() => {}} onChange={() => {}} />);
    expect(screen.getByTestId('app-version')).toHaveTextContent(v);
  });
});

describe('no install button', () => {
  it('App never offers a PWA "Install" button, even when the browser offers to install', async () => {
    const src = fs.readFileSync('src/App.jsx', 'utf8');
    expect(src).not.toMatch(/beforeinstallprompt/);
    expect(src).not.toMatch(/⬇ Install/);
  });
});
