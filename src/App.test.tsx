import React from 'react';
import { render, screen } from '@testing-library/react';
import App from './App';

jest.mock('antd/es/input/TextArea', () => 'textarea');
jest.mock('./ReusableComponents/Confetti', () => ({
  HeroConfetti: () => null,
  FullScreenConfetti: () => null,
}));

test('renders the game home page', () => {
  window.scrollTo = jest.fn();
  render(<App />);
  expect(screen.getByRole('heading', { name: /welcome to stselab games/i })).toBeInTheDocument();
});
