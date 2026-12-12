import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";

const credentialsSchema = z.object({
    email: z.string().trim().min(3).max(254),
    password: z.string().min(1).max(72),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
    session: {
        strategy: "jwt",
        maxAge: 8 * 60 * 60,
    },
    pages: {
        signIn: "/login",
    },
    providers: [
        Credentials({
            credentials: {
                email: { label: "Username or email", type: "text" },
                password: { label: "Password", type: "password" },
            },
            async authorize(credentials) {
                const parsed = credentialsSchema.safeParse(credentials);

                if (!parsed.success) return null;

                const email = parsed.data.email.toLowerCase();

                if (
                    Buffer.byteLength(parsed.data.password, "utf8") > 72
                ) return null;

                const result = await db.query(
                    `SELECT id,email,display_name,password_hash,disabled
                     FROM users WHERE email=$1 OR username=$1 LIMIT 1`,
                    [email]
                );

                const user = result.rows[0];

                if (!user || user.disabled) return null;

                const valid = await bcrypt.compare(
                    parsed.data.password,
                    user.password_hash
                );

                if (!valid) return null;

                return {
                    id: user.id,
                    email: user.email,
                    name: user.display_name,
                };
            },
        }),
    ],
    callbacks: {
        async jwt({ token, user }) {
            if (user?.id) token.sub = user.id;
            return token;
        },
        async session({ session, token }) {
            if (session.user && token.sub) {
                session.user.id = token.sub;
            }

            return session;
        },
    },
});