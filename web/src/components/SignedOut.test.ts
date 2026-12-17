// nexxo-fp: 98f01e37
// AC-WEB-06: sign-up and sign-in errors appear in their own card on the signed-out screen.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SignedOutView, type SignedOutViewProps } from './SignedOut.tsx';

const base: SignedOutViewProps = {
  handle: '',
  handleError: null,
  signUpError: null,
  signInError: null,
  busy: false,
  onHandleChange: () => {},
  onSignUp: () => {},
  onSignIn: () => {},
};

function cards(props: Partial<SignedOutViewProps>): { signUp: string; signIn: string } {
  const html = renderToStaticMarkup(createElement(SignedOutView, { ...base, ...props }));
  const [signUp, signIn] = html.split('<section').slice(1);
  if (signUp === undefined || signIn === undefined) throw new Error(`expected two cards, got: ${html}`);
  return { signUp, signIn };
}

describe('AC-WEB-06: signed-out errors', () => {
  it('AC-WEB-06: a sign-in error (429) shows under the sign-in button, not in the sign-up card', () => {
    const message = 'Too many attempts. Wait a minute and try again.';
    const { signUp, signIn } = cards({ signInError: message });
    expect(signIn).toContain(message);
    expect(signIn.indexOf(message)).toBeGreaterThan(signIn.indexOf('Sign in with a passkey'));
    expect(signUp).not.toContain(message);
  });

  it('AC-WEB-06: a sign-up error shows in the sign-up card, not under the sign-in button', () => {
    const message = 'That handle is taken.';
    const { signUp, signIn } = cards({ signUpError: message });
    expect(signUp).toContain(message);
    expect(signIn).not.toContain(message);
  });

  it('AC-WEB-06: with no errors neither card shows an error alert apart from the empty handle hint', () => {
    const { signUp, signIn } = cards({});
    expect(signIn).not.toContain('role="alert"');
    expect(signUp.match(/role="alert"/g)).toHaveLength(1);
  });
});
