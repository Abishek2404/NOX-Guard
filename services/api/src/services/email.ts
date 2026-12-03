/**
 * Email service — Resend transactional email provider.
 * The Resend API key lives only on the server. The mobile app never sees it.
 */

import { Resend } from "resend";
import { config } from "@/config/env";
import type { EmailAlertContent } from "@nox-guard/shared";

const resend = new Resend(config.resendApiKey);

export async function sendEmail(content: EmailAlertContent) {
  const { data, error } = await resend.emails.send({
    from: config.emailFrom,
    to: content.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    attachments: content.attachments?.map((a) => ({
      filename: a.filename,
      path: a.path,
      contentType: a.contentType,
    })),
  });

  if (error) {
    throw new Error(`Resend error: ${error.message}`);
  }

  return data;
}

/**
 * Builds the security alert email content.
 */
export function buildSecurityAlertEmail({
  to,
  eventType,
  eventTime,
  deviceModel,
  location,
  hasPhoto,
  eventLink,
}: {
  to: string;
  eventType: string;
  eventTime: string;
  deviceModel: string;
  location?: string;
  hasPhoto?: boolean;
  eventLink?: string;
}): EmailAlertContent {
  const locationLine = location
    ? `<p><strong>Location:</strong> ${location}</p>`
    : "<p><em>Location evidence not enabled for this event.</em></p>";
  const photoLine = hasPhoto
    ? `<p><strong>Photo evidence:</strong> Attached to this alert.</p>`
    : "<p><em>Photo evidence not enabled for this event.</em></p>";
  const eventLinkLine = eventLink
    ? `<p><strong>View event:</strong> <a href="${eventLink}">${eventLink}</a></p>`
    : "";

  const html = `
    <h2>NOX Guard Security Alert</h2>
    <p>A security event was detected on your device.</p>
    <p><strong>Event type:</strong> ${eventType}</p>
    <p><strong>Event time:</strong> ${eventTime}</p>
    <p><strong>Device:</strong> ${deviceModel}</p>
    ${locationLine}
    ${photoLine}
    ${eventLinkLine}
    <hr />
    <p style="color:#64748b;font-size:12px;">This email was sent by NOX Guard. You configured this address to receive security alerts.</p>
  `;

  const text = `
NOX Guard Security Alert

A security event was detected on your device.

Event type: ${eventType}
Event time: ${eventTime}
Device: ${deviceModel}
${location ? `Location: ${location}` : "Location evidence not enabled for this event."}
${hasPhoto ? "Photo evidence: Attached to this alert." : "Photo evidence not enabled for this event."}
${eventLink ? `View event: ${eventLink}` : ""}
  `;

  return {
    to,
    subject: "NOX Guard Security Alert",
    html,
    text,
  };
}
