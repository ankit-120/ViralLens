"use client";

import AuthForm from "@/components/AuthForm";
import { api } from "@/lib/api";

export default function SignupPage() {
  return <AuthForm mode="signup" onSubmit={(email, password) => api.signup(email, password)} />;
}
