import type { NextApiRequest, NextApiResponse } from "next";
import { sendMail } from "../../lib/email";
import { requireTrustedAdmin } from "../../lib/require-trusted-admin";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!await requireTrustedAdmin(req, res)) return;
  try {
    await sendMail({
      to: "YOUR_EMAIL@gmail.com",
      subject: "Iron Acre Email Test",
      html: `
        <h1>Iron Acre Email Test</h1>

        <p>If you're reading this then email sending is working.</p>

        <p>💪 See you in the yard.</p>
      `,
      text: "Iron Acre Email Test",
    });

    return res.status(200).json({
      success: true,
    });
  } catch (err: any) {
    console.error(err);

    return res.status(500).json({
      success: false,
      error: "Email test failed",
    });
  }
}
