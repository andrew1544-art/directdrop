declare module "mjml" {
  interface MjmlOptions {
    validationLevel?: "skip" | "soft" | "strict";
    [key: string]: unknown;
  }
  interface MjmlResult {
    html: string;
    errors: Array<{ line: number; message: string; tagName?: string; formattedMessage?: string }>;
  }
  function mjml2html(input: string, options?: MjmlOptions): MjmlResult;
  export = mjml2html;
}