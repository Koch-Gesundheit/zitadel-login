import { changePassword, resetPassword } from "@/lib/actions/password";
import { resendVerification } from "@/lib/actions/verify";
import { UNKNOWN_USER_ID } from "@/lib/constants";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { create } from "@zitadel/client";
import { PasswordComplexitySettingsSchema } from "@zitadel/proto/zitadel/settings/v2/password_settings_pb";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SetPasswordForm } from "./set-password-form";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/lib/actions/password", () => ({
  changePassword: vi.fn(),
  resetPassword: vi.fn(),
  sendPassword: vi.fn(),
}));

vi.mock("@/lib/actions/verify", () => ({
  resendVerification: vi.fn(),
}));

vi.mock("@/lib/actions/flow", () => ({
  handleServerActionResponse: vi.fn(),
}));

const defaultComplexitySettings = create(PasswordComplexitySettingsSchema, {
  minLength: 8n,
  requiresUppercase: false,
  requiresLowercase: false,
  requiresNumber: false,
  requiresSymbol: false,
});

describe("SetPasswordForm", () => {
  afterEach(cleanup);

  test("should autofocus the code input when codeRequired is true", () => {
    const { getByTestId } = render(
      <SetPasswordForm
        passwordComplexitySettings={defaultComplexitySettings}
        loginName="test@example.com"
        userId="user-1"
        codeRequired={true}
      />,
    );
    expect(getByTestId("code-text-input")).toHaveFocus();
  });

  test("should use translated resend accessible name when codeRequired is true", () => {
    render(
      <SetPasswordForm
        passwordComplexitySettings={defaultComplexitySettings}
        loginName="test@example.com"
        userId="user-1"
        codeRequired={true}
      />,
    );

    expect(screen.getByRole("button", { name: "set.resend" })).toBeInTheDocument();
  });

  test("should autofocus the password input when codeRequired is false", () => {
    const { getByTestId } = render(
      <SetPasswordForm
        passwordComplexitySettings={defaultComplexitySettings}
        loginName="test@example.com"
        userId="user-1"
        codeRequired={false}
      />,
    );
    expect(getByTestId("password-set-text-input")).toHaveFocus();
  });
});

describe("SetPasswordForm bei unbrauchbarem Code", () => {
  const CTA = "bg-cta";

  beforeEach(() => {
    vi.mocked(changePassword).mockReset();
    vi.mocked(resetPassword).mockReset();
  });

  afterEach(cleanup);

  function renderForm(code?: string, userId = "user-1") {
    return render(
      <SetPasswordForm
        passwordComplexitySettings={defaultComplexitySettings}
        loginName="test@example.com"
        userId={userId}
        code={code}
        codeRequired={true}
      />,
    );
  }

  async function submit(view: ReturnType<typeof renderForm>, values: { code?: string; password?: string } = {}) {
    const password = values.password ?? "Test-Probe-1104!x";

    if (values.code !== undefined) {
      fireEvent.change(view.getByTestId("code-text-input"), { target: { value: values.code } });
    }
    fireEvent.change(view.getByTestId("password-set-text-input"), { target: { value: password } });
    fireEvent.change(view.getByTestId("password-set-confirm-text-input"), { target: { value: password } });

    const button = view.getByTestId("submit-button");
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
  }

  async function submitDeadLink() {
    vi.mocked(changePassword).mockResolvedValue({ error: "Text vom Server", codeProblem: true });
    const view = renderForm("code-aus-dem-link");
    await submit(view);
    await view.findByText("set.errors.linkUnusable");
    return view;
  }

  describe("Link aus der Mail (Code steckt im Link)", () => {
    test("zeigt keine Zeile „Keinen Code erhalten?“, weil keine zweite Mail kommt", () => {
      const view = renderForm("code-aus-dem-link");

      expect(view.queryByTestId("resend-button")).not.toBeInTheDocument();
      expect(view.queryByTestId("new-link-button")).not.toBeInTheDocument();
      expect(view.getByTestId("submit-button").className).toContain(CTA);
    });

    test("toter Link: nur der Satz und genau ein Hauptknopf, der den neuen Link schickt", async () => {
      const view = await submitDeadLink();

      expect(view.queryByText("Text vom Server")).not.toBeInTheDocument();
      const button = view.getByTestId("new-link-button");
      expect(button.tagName).toBe("BUTTON");
      expect(button).not.toHaveAttribute("href");
      expect(button).toHaveTextContent("set.newLink");
      expect(button.className).toContain(CTA);

      // Weiter, Code und Passwortfelder verschwinden: es bleibt eine Handlung
      expect(view.queryByTestId("submit-button")).not.toBeInTheDocument();
      expect(view.queryByTestId("code-text-input")).not.toBeInTheDocument();
      expect(view.queryByTestId("password-set-text-input")).not.toBeInTheDocument();
      expect(view.queryByTestId("resend-button")).not.toBeInTheDocument();
    });

    test("der Knopf schickt den neuen Link an das Konto aus dem Link und bestätigt es", async () => {
      vi.mocked(resetPassword).mockResolvedValue({});
      const view = await submitDeadLink();

      fireEvent.click(view.getByTestId("new-link-button"));

      expect(await view.findByTestId("link-resent")).toHaveTextContent("set.linkResent");
      expect(resetPassword).toHaveBeenCalledWith(expect.objectContaining({ loginName: "test@example.com" }));
      expect(view.queryByTestId("new-link-button")).not.toBeInTheDocument();
      expect(view.queryByText("set.errors.linkUnusable")).not.toBeInTheDocument();
      expect(view.queryByTestId("submit-button")).not.toBeInTheDocument();
    });

    test("scheitert das Schicken, bleiben Satz und Knopf stehen, kein Formular kommt zurück", async () => {
      vi.mocked(resetPassword).mockResolvedValue({ error: "Gerade nicht möglich" });
      const view = await submitDeadLink();

      fireEvent.click(view.getByTestId("new-link-button"));

      expect(await view.findByText("Gerade nicht möglich")).toBeInTheDocument();
      expect(view.queryByTestId("link-resent")).not.toBeInTheDocument();
      expect(view.getByText("set.errors.linkUnusable")).toBeInTheDocument();
      await waitFor(() => expect(view.getByTestId("new-link-button")).toBeEnabled());
      expect(view.queryByTestId("password-set-text-input")).not.toBeInTheDocument();
      expect(view.queryByTestId("submit-button")).not.toBeInTheDocument();
    });

    test("während des Schickens bleibt der Knopf stehen (gesperrt), das Formular kommt nicht zurück", async () => {
      let fertig: (wert: object) => void = () => {};
      vi.mocked(resetPassword).mockReturnValue(new Promise((resolve) => (fertig = resolve)) as never);
      const view = await submitDeadLink();

      fireEvent.click(view.getByTestId("new-link-button"));

      await waitFor(() => expect(view.getByTestId("new-link-button")).toBeDisabled());
      expect(view.getByText("set.errors.linkUnusable")).toBeInTheDocument();
      expect(view.queryByTestId("password-set-text-input")).not.toBeInTheDocument();

      fertig({});
      expect(await view.findByTestId("link-resent")).toBeInTheDocument();
    });

    test("nach dem Schicken liegt der Fokus auf der Bestätigung", async () => {
      vi.mocked(resetPassword).mockResolvedValue({});
      const view = await submitDeadLink();

      fireEvent.click(view.getByTestId("new-link-button"));

      const bestaetigung = await view.findByTestId("link-resent");
      await waitFor(() => expect(bestaetigung).toHaveFocus());
    });

    test("solange nur der tote Link gezeigt wird, trägt das Formular data-link-tot (der Untertitel blendet sich aus)", async () => {
      const view = await submitDeadLink();

      expect(view.container.querySelector("form[data-link-tot]")).not.toBeNull();
    });

    test("wirft der Server, steht der allgemeine Fehler da und keine Bestätigung", async () => {
      vi.mocked(resetPassword).mockRejectedValue(new Error("weg"));
      const view = await submitDeadLink();

      fireEvent.click(view.getByTestId("new-link-button"));

      expect(await view.findByText("set.errors.couldNotResetPassword")).toBeInTheDocument();
      expect(view.queryByTestId("link-resent")).not.toBeInTheDocument();
    });

    test("ein selbst geänderter Code ist ein Eingabefehler: Weiter bleibt, der neue Link ist ein Nebenweg", async () => {
      vi.mocked(changePassword).mockResolvedValue({ error: "Der Code stimmt nicht", codeProblem: true });
      const view = renderForm("code-aus-dem-link");

      await submit(view, { code: "000000" });

      expect(await view.findByText("Der Code stimmt nicht")).toBeInTheDocument();
      expect(view.queryByText("set.errors.linkUnusable")).not.toBeInTheDocument();
      expect(view.queryByTestId("new-link-button")).not.toBeInTheDocument();
      const nebenweg = view.getByTestId("new-code-button");
      expect(nebenweg).toHaveTextContent("set.newLink");
      expect(nebenweg.className).not.toContain(CTA);
      expect(view.getByTestId("submit-button")).toBeEnabled();
    });
  });

  describe("Code selbst eingetippt (nach „Passwort zurücksetzen“)", () => {
    test("der Hinweis „Code gesendet“ steht im Formular und wird von der Bestätigung ersetzt, nicht ergänzt", async () => {
      vi.mocked(resetPassword).mockResolvedValue({});
      const view = render(
        <SetPasswordForm
          passwordComplexitySettings={defaultComplexitySettings}
          loginName="test@example.com"
          userId="user-1"
          codeRequired={true}
          codeSent={true}
        />,
      );
      expect(view.getByTestId("code-sent")).toHaveTextContent("set.codeSent");

      fireEvent.click(view.getByTestId("resend-button"));

      expect(await view.findByTestId("code-resent")).toBeInTheDocument();
      expect(view.queryByTestId("code-sent")).not.toBeInTheDocument();
    });

    test("die Zeile „Keinen Code erhalten?“ schickt einen neuen Code und bestätigt mit dem Hinweis zur Adresse", async () => {
      vi.mocked(resetPassword).mockResolvedValue({});
      const view = renderForm();

      fireEvent.click(view.getByTestId("resend-button"));

      expect(await view.findByTestId("code-resent")).toHaveTextContent("set.codeResent");
      expect(view.queryByTestId("resend-button")).not.toBeInTheDocument();
      expect(view.getByTestId("code-text-input")).toBeInTheDocument();
      expect(view.getByTestId("submit-button")).toBeInTheDocument();
    });

    test("falscher Code: Text des Servers, Weiter bleibt Hauptknopf, „Neuen Code schicken“ als Textlink", async () => {
      vi.mocked(changePassword).mockResolvedValue({ error: "Der Code stimmt nicht", codeProblem: true });
      const view = renderForm();

      await submit(view, { code: "000000" });

      expect(await view.findByText("Der Code stimmt nicht")).toBeInTheDocument();
      const nebenweg = view.getByTestId("new-code-button");
      expect(nebenweg).toHaveTextContent("set.newCode");
      expect(nebenweg.className).not.toContain(CTA);
      expect(view.getByTestId("submit-button")).toBeEnabled();
      expect(view.getByTestId("submit-button").className).toContain(CTA);
      // Die obere Zeile verschwindet, solange die Meldung steht: ein Weg zum neuen Code, nicht zwei
      expect(view.queryByTestId("resend-button")).not.toBeInTheDocument();
    });

    test("„Neuen Code schicken“ nach falschem Code bestätigt und blendet die Meldung aus", async () => {
      vi.mocked(changePassword).mockResolvedValue({ error: "Der Code stimmt nicht", codeProblem: true });
      vi.mocked(resetPassword).mockResolvedValue({});
      const view = renderForm();
      await submit(view, { code: "000000" });
      await view.findByText("Der Code stimmt nicht");

      fireEvent.click(view.getByTestId("new-code-button"));

      expect(await view.findByTestId("code-resent")).toBeInTheDocument();
      expect(view.queryByText("Der Code stimmt nicht")).not.toBeInTheDocument();
      expect(view.queryByTestId("new-code-button")).not.toBeInTheDocument();
    });

    test("eine unbekannte Adresse (Platzhalter-ID) sieht dasselbe wie ein falscher Code", async () => {
      vi.mocked(changePassword).mockResolvedValue({ error: "Der Code stimmt nicht", codeProblem: true });
      const view = renderForm(undefined, UNKNOWN_USER_ID);

      await submit(view, { code: "000000" });

      expect(await view.findByText("Der Code stimmt nicht")).toBeInTheDocument();
      expect(view.getByTestId("new-code-button")).toBeInTheDocument();
      expect(view.queryByText("set.errors.linkUnusable")).not.toBeInTheDocument();
      expect(changePassword).toHaveBeenCalledWith(expect.objectContaining({ userId: UNKNOWN_USER_ID, code: "000000" }));
    });
  });

  test("andere Fehler zeigen nur den Alert, ohne Knopf für Link oder Code", async () => {
    vi.mocked(changePassword).mockResolvedValue({ error: "Das Passwort ist zu schwach" });
    const view = renderForm("code-aus-dem-link");

    await submit(view);

    expect(await view.findByText("Das Passwort ist zu schwach")).toBeInTheDocument();
    expect(view.queryByTestId("new-link-button")).not.toBeInTheDocument();
    expect(view.queryByTestId("new-code-button")).not.toBeInTheDocument();
  });

  test("der Nebenweg verschwindet, wenn der nächste Versuch an etwas anderem scheitert", async () => {
    vi.mocked(changePassword)
      .mockResolvedValueOnce({ error: "Der Code stimmt nicht", codeProblem: true })
      .mockResolvedValueOnce({ error: "Das Passwort ist zu schwach" });
    const view = renderForm();

    await submit(view, { code: "000000" });
    expect(await view.findByTestId("new-code-button")).toBeInTheDocument();

    await submit(view, { code: "123456" });
    expect(await view.findByText("Das Passwort ist zu schwach")).toBeInTheDocument();
    expect(view.queryByTestId("new-code-button")).not.toBeInTheDocument();
  });

  test("ohne Fehler erscheint kein Knopf für einen neuen Link", () => {
    const view = renderForm("code-aus-dem-link");

    expect(view.queryByTestId("new-link-button")).not.toBeInTheDocument();
    expect(view.queryByTestId("new-code-button")).not.toBeInTheDocument();
  });
});

// Fork Koch Gesundheit (testkonto-zitadel-1204): erstes Passwort ohne Code, die Bestätigung aus dem Code der Mail fehlt
// oder ist abgelaufen (Sanya am 03.12.2026: Code 19:45:43 bestätigt, „Weiter“ um 19:53, Meldung „User Verification Check
// has to be done“ ohne Ausweg).
describe("SetPasswordForm, Bestätigung mit dem Code abgelaufen", () => {
  const CTA = "bg-cta";
  const PASSWORT = "Test-Probe-1205!x";

  beforeEach(() => {
    vi.mocked(changePassword).mockReset();
    vi.mocked(resendVerification).mockReset();
    push.mockReset();
  });

  afterEach(cleanup);

  async function bisZurMeldung() {
    vi.mocked(changePassword).mockResolvedValue({ error: "set.errors.verificationExpired", verificationExpired: true });
    const view = render(
      <SetPasswordForm
        passwordComplexitySettings={defaultComplexitySettings}
        loginName="tu-einrichtung@community.test"
        userId="user-1"
        organization="org-1"
        requestId="oidc_req-1"
        codeRequired={false}
      />,
    );
    fireEvent.change(view.getByTestId("password-set-text-input"), { target: { value: PASSWORT } });
    fireEvent.change(view.getByTestId("password-set-confirm-text-input"), { target: { value: PASSWORT } });
    const weiter = view.getByTestId("submit-button");
    await waitFor(() => expect(weiter).toBeEnabled());
    fireEvent.click(weiter);
    await view.findByText("set.errors.verificationExpired");
    return view;
  }

  test("zeigt den Satz und genau einen Hauptknopf „Neuen Code schicken“, keine Felder und kein Weiter", async () => {
    const view = await bisZurMeldung();

    expect(changePassword).toHaveBeenCalledWith(expect.not.objectContaining({ code: expect.anything() }));
    const knopf = view.getByTestId("new-code-after-expiry-button");
    expect(knopf).toHaveTextContent("set.newCode");
    expect(knopf.className).toContain(CTA);
    expect(view.queryByTestId("password-set-text-input")).not.toBeInTheDocument();
    expect(view.queryByTestId("password-set-confirm-text-input")).not.toBeInTheDocument();
    expect(view.queryByTestId("submit-button")).not.toBeInTheDocument();
    expect(view.queryByTestId("new-code-button")).not.toBeInTheDocument();
    expect(view.queryByText("User Verification Check has to be done")).not.toBeInTheDocument();
  });

  test("der Fokus liegt auf dem Knopf, weil Weiter verschwunden ist", async () => {
    const view = await bisZurMeldung();

    await waitFor(() => expect(view.getByTestId("new-code-after-expiry-button")).toHaveFocus());
  });

  test("der Knopf schickt einen neuen Code an das Konto und führt zur Seite für den Code", async () => {
    vi.mocked(resendVerification).mockResolvedValue({} as any);
    const view = await bisZurMeldung();

    fireEvent.click(view.getByTestId("new-code-after-expiry-button"));

    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(resendVerification).toHaveBeenCalledWith({ userId: "user-1", isInvite: true, requestId: "oidc_req-1" });
    const ziel = new URL(push.mock.calls[0][0], "https://login.example");
    expect(ziel.pathname).toBe("/verify");
    expect(Object.fromEntries(ziel.searchParams)).toEqual({
      loginName: "tu-einrichtung@community.test",
      userId: "user-1",
      invite: "true",
      codeSent: "true",
      organization: "org-1",
      requestId: "oidc_req-1",
    });
  });

  test("während des Schickens bleiben Satz und Knopf stehen, der Knopf ist gesperrt", async () => {
    let fertig: (wert: any) => void = () => {};
    vi.mocked(resendVerification).mockReturnValue(new Promise((resolve) => (fertig = resolve)));
    const view = await bisZurMeldung();

    fireEvent.click(view.getByTestId("new-code-after-expiry-button"));

    await waitFor(() => expect(view.getByTestId("new-code-after-expiry-button")).toBeDisabled());
    expect(view.getByText("set.errors.verificationExpired")).toBeInTheDocument();
    expect(view.queryByTestId("submit-button")).not.toBeInTheDocument();
    fertig({});
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  });

  test("scheitert das Schicken, steht der Grund da, der Knopf bleibt und niemand wird weitergeleitet", async () => {
    vi.mocked(resendVerification).mockRejectedValue(new Error("Netz weg"));
    const view = await bisZurMeldung();

    fireEvent.click(view.getByTestId("new-code-after-expiry-button"));

    await view.findByText("set.errors.couldNotSendNewCode");
    expect(view.getByTestId("new-code-after-expiry-button")).toBeEnabled();
    expect(view.queryByTestId("password-set-text-input")).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  test("antwortet der Server mit einem Fehler, steht sein Text da und niemand wird weitergeleitet", async () => {
    vi.mocked(resendVerification).mockResolvedValue({ error: "Text vom Server" });
    const view = await bisZurMeldung();

    fireEvent.click(view.getByTestId("new-code-after-expiry-button"));

    await view.findByText("Text vom Server");
    expect(view.getByTestId("new-code-after-expiry-button")).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });

  test("andere Fehler beim ersten Passwort lassen Felder und Weiter stehen", async () => {
    vi.mocked(changePassword).mockResolvedValue({ error: "Text vom Server" });
    const view = render(
      <SetPasswordForm
        passwordComplexitySettings={defaultComplexitySettings}
        loginName="tu-einrichtung@community.test"
        userId="user-1"
        codeRequired={false}
      />,
    );
    fireEvent.change(view.getByTestId("password-set-text-input"), { target: { value: PASSWORT } });
    fireEvent.change(view.getByTestId("password-set-confirm-text-input"), { target: { value: PASSWORT } });
    const weiter = view.getByTestId("submit-button");
    await waitFor(() => expect(weiter).toBeEnabled());
    fireEvent.click(weiter);

    await view.findByText("Text vom Server");
    expect(view.getByTestId("password-set-text-input")).toBeInTheDocument();
    expect(view.getByTestId("submit-button")).toBeInTheDocument();
    expect(view.queryByTestId("new-code-after-expiry-button")).not.toBeInTheDocument();
  });
});
