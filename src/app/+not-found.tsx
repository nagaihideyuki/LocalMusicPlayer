import { Redirect } from 'expo-router';

/** Other apps can open any address that starts with `crate:`. All of them lead to the songs. */
export default function NotFound() {
  return <Redirect href="/" />;
}
