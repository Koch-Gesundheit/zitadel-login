"use client";

import { lowerCaseValidator, numberValidator, symbolValidator, upperCaseValidator } from "@/helpers/validators";
import { changePassword, resetPassword, sendPassword } from "@/lib/actions/password";
import { resendVerification } from "@/lib/actions/verify";
import { handleServerActionResponse } from "@/lib/client-utils";
import { useSettledAction } from "@/lib/settled-action";
import { create } from "@zitadel/client";
import { ChecksSchema } from "@zitadel/proto/zitadel/session/v2/session_service_pb";
import { PasswordComplexitySettings } from "@zitadel/proto/zitadel/settings/v2/password_settings_pb";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FieldValues, useForm } from "react-hook-form";
import { Alert, AlertType } from "./alert";
import { BackButton } from "./back-button";
import { Button, ButtonVariants } from "./button";
import { TextInput } from "./input";
import { PasswordComplexity } from "./password-complexity";
import { Spinner } from "./spinner";
import { Translated } from "./translated";

type Inputs =
  | {
      code: string;
      password: string;
      confirmPassword: string;
    }
  | FieldValues;

type Props = {
  code?: string;
  passwordComplexitySettings: PasswordComplexitySettings;
  loginName: string;
  userId: string;
  organization?: string;
  defaultOrganization?: string;
  requestId?: string;
  codeRequired: boolean;
  // Hinweis „Code gesendet“ (nur nach „Passwort zurücksetzen“); steht im Formular, damit die Bestätigung nach dem
  // erneuten Schicken ihn ersetzt statt sich darunter zu stapeln
  codeSent?: boolean;
};

export function SetPasswordForm({
  passwordComplexitySettings,
  organization,
  defaultOrganization,
  requestId,
  loginName,
  userId,
  code,
  codeRequired,
  codeSent = false,
}: Props) {
  const { register, handleSubmit, watch, formState } = useForm<Inputs>({
    mode: "onChange",
    defaultValues: {
      code: code ?? "",
    },
  });

  const t = useTranslations("password");

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  // Der Code, den der Server zuletzt als unbrauchbar gemeldet hat (null: es gibt keine solche Meldung)
  const [unusableCode, setUnusableCode] = useState<string | null>(null);
  // Ein neuer Link oder Code ist angefordert; vorher kam nach „Erneut senden“ keine Rückmeldung
  const [resent, setResent] = useState<boolean>(false);
  // Der Link aus der Mail ist tot: ab dann zeigt die Seite nur noch den Satz und den einen Knopf, auch während des
  // Schickens und nach einem Fehler beim Schicken, bis der neue Link unterwegs ist
  const [linkTot, setLinkTot] = useState<boolean>(false);
  // Fork Koch Gesundheit (testkonto-zitadel-1204): Die Bestätigung mit dem Code aus der Mail fehlt in diesem Browser oder
  // ist abgelaufen. Dann zeigt die Seite nur den Satz und den Knopf „Neuen Code schicken“, der zurück zur Code-Seite führt.
  const [verificationExpired, setVerificationExpired] = useState<boolean>(false);
  const bestaetigungRef = useRef<HTMLSpanElement>(null);
  const neuerCodeRef = useRef<HTMLButtonElement>(null);

  const router = useRouter();
  const runAction = useSettledAction();

  async function resendCode() {
    setResent(false);
    setLoading(true);

    const response = await resetPassword({
      loginName,
      organization,
      defaultOrganization,
      requestId,
    })
      .catch(() => {
        setError(t("set.errors.couldNotResetPassword"));
        return;
      })
      .finally(() => {
        setLoading(false);
      });

    if (!response) {
      return;
    }

    if ("error" in response && typeof response.error === "string") {
      setError(response.error);
      return;
    }

    // Auch für eine Adresse ohne Konto antwortet der Server ohne Fehler (ignoreUnknownUsernames); die Bestätigung bleibt gleich
    setError("");
    setUnusableCode(null);
    setResent(true);
  }

  // Nach dem Schicken springt der Fokus auf die Bestätigung, damit Bildschirmleser sie vorlesen und die Tastatur nicht
  // auf dem verschwundenen Knopf hängt
  useEffect(() => {
    if (resent) {
      bestaetigungRef.current?.focus();
    }
  }, [resent]);

  // Weiter verschwindet mit der Meldung zur abgelaufenen Bestätigung; der Fokus geht auf den Knopf, der jetzt hilft
  useEffect(() => {
    if (verificationExpired) {
      neuerCodeRef.current?.focus();
    }
  }, [verificationExpired]);

  // Die Meldung zur abgelaufenen Bestätigung bleibt stehen, während der Code unterwegs ist; scheitert das Schicken, tritt
  // der Grund an ihre Stelle und der Knopf bleibt für den nächsten Versuch.
  async function newCodeAfterExpiry() {
    setLoading(true);

    const response = await resendVerification({ userId, isInvite: true, requestId })
      .catch(() => {
        setError(t("set.errors.couldNotSendNewCode"));
        return;
      })
      .finally(() => {
        setLoading(false);
      });

    if (!response) {
      return;
    }

    if ("error" in response && typeof response.error === "string" && response.error) {
      setError(response.error);
      return;
    }

    const params = new URLSearchParams({ loginName, userId, invite: "true", codeSent: "true" });
    if (organization) {
      params.set("organization", organization);
    }
    if (requestId) {
      params.set("requestId", requestId);
    }
    router.push(`/verify?${params}`);
  }

  async function submitPassword(values: Inputs) {
    setLoading(true);
    setError("");
    setUnusableCode(null);
    setResent(false);

    let payload: { userId: string; password: string; code?: string; organization?: string } = {
      userId: userId,
      password: values.password,
      organization,
    };

    // this is not required for initial password setup
    if (codeRequired) {
      payload = { ...payload, code: values.code };
    }

    const changeResponse = await runAction(() => changePassword(payload)).catch(() => {
      setError(t("set.errors.couldNotSetPassword"));
      setLoading(false);
      return;
    });

    if (changeResponse && "error" in changeResponse) {
      setLoading(false);
      if ("verificationExpired" in changeResponse && changeResponse.verificationExpired) {
        setVerificationExpired(true);
        setError(changeResponse.error);
        return;
      }

      if ("codeProblem" in changeResponse && changeResponse.codeProblem) {
        // Steht der Code aus dem Link unverändert im Feld, ist der Link das Problem, sonst die Eingabe.
        if (code && values.code === code) {
          setLinkTot(true);
        } else {
          setError(changeResponse.error);
        }
        setUnusableCode(values.code ?? "");
        return;
      }

      setError(changeResponse.error);
      return;
    }

    if (!changeResponse) {
      setLoading(false);
      setError(t("set.errors.couldNotSetPassword"));
      return;
    }

    const params = new URLSearchParams({});

    if (loginName) {
      params.append("loginName", loginName);
    }
    if (organization) {
      params.append("organization", organization);
    }

    await new Promise((resolve) => setTimeout(resolve, 2000)); // Wait for a second to avoid eventual consistency issues with an initial password being set

    const passwordResponse = await runAction(() =>
      sendPassword({
        loginName,
        organization,
        checks: create(ChecksSchema, {
          password: { password: values.password },
        }),
        requestId,
      }),
    ).catch(() => {
      setError(t("set.errors.couldNotVerifyPassword"));
      setLoading(false);
      return;
    });

    setLoading(false);
    handleServerActionResponse(passwordResponse as any, router, setError);

    return;
  }

  const { errors } = formState;

  const watchPassword = watch("password", "");
  const watchConfirmPassword = watch("confirmPassword", "");

  // Der Code steckt im Link aus der Mail: dann gibt es nichts abzutippen und keine zweite Mail, auf die man warten müsste
  const linkFlow = !!code;
  const codeProblem = unusableCode !== null;
  // Toter Link: Die Seite zeigt nur noch die Meldung und genau einen Knopf, der den neuen Link schickt (Felder weg,
  // damit niemand denselben toten Code noch einmal abschickt); nach dem Schicken nur noch die Bestätigung
  const onlyNewLink = linkFlow && (linkTot || resent);
  // Felder weg, solange nur der Weg zum neuen Code angeboten wird (dasselbe Passwort ginge ohne Bestätigung nicht durch)
  const fieldsHidden = onlyNewLink || verificationExpired;

  const hasMinLength = passwordComplexitySettings && watchPassword?.length >= passwordComplexitySettings.minLength;
  const hasSymbol = symbolValidator(watchPassword);
  const hasNumber = numberValidator(watchPassword);
  const hasUppercase = upperCaseValidator(watchPassword);
  const hasLowercase = lowerCaseValidator(watchPassword);

  const policyIsValid =
    passwordComplexitySettings &&
    (passwordComplexitySettings.requiresLowercase ? hasLowercase : true) &&
    (passwordComplexitySettings.requiresNumber ? hasNumber : true) &&
    (passwordComplexitySettings.requiresUppercase ? hasUppercase : true) &&
    (passwordComplexitySettings.requiresSymbol ? hasSymbol : true) &&
    hasMinLength;

  return (
    <>
      <form className="w-full" data-link-tot={fieldsHidden ? "" : undefined}>
        <div className="mb-4 grid grid-cols-1 gap-4 pt-4">
          <input
            type="text"
            name="username"
            autoComplete="username"
            value={loginName}
            readOnly
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
          />
          {codeSent && !resent && (
            <Alert type={AlertType.INFO}>
              <span data-testid="code-sent">{t("set.codeSent")}</span>
            </Alert>
          )}
          {codeRequired && !linkFlow && resent && (
            <Alert type={AlertType.INFO}>
              <span ref={bestaetigungRef} tabIndex={-1} className="outline-none" data-testid="code-resent">
                {t("set.codeResent")}
              </span>
            </Alert>
          )}
          {codeRequired && !linkFlow && !resent && !codeProblem && (
            <Alert type={AlertType.INFO}>
              <div className="flex flex-row">
                <span className="mr-auto flex-1 text-left">
                  <Translated i18nKey="set.noCodeReceived" namespace="password" />
                </span>
                <button
                  aria-label={t("set.resend")}
                  disabled={loading}
                  type="button"
                  className="text-primary-light-500 hover:text-primary-light-400 dark:text-primary-dark-500 hover:dark:text-primary-dark-400 ml-4 inline-flex min-h-11 cursor-pointer items-center underline underline-offset-4 disabled:cursor-default disabled:text-gray-400 dark:disabled:text-gray-700"
                  onClick={() => {
                    resendCode();
                  }}
                  data-testid="resend-button"
                >
                  <Translated i18nKey="set.resend" namespace="password" />
                </button>
              </div>
            </Alert>
          )}
          {codeRequired && !fieldsHidden && (
            <div>
              <TextInput
                type="text"
                autoFocus
                required
                {...register("code", {
                  required: t("set.required.code"),
                })}
                label={t("set.labels.code")}
                autoComplete="one-time-code"
                error={errors.code?.message as string}
                data-testid="code-text-input"
              />
            </div>
          )}
          {!fieldsHidden && (
            <>
              <div>
                <TextInput
                  type="password"
                  autoComplete="new-password"
                  autoFocus={!codeRequired}
                  required
                  {...register("password", {
                    required: t("set.required.newPassword"),
                  })}
                  label={t("set.labels.newPassword")}
                  error={errors.password?.message as string}
                  data-testid="password-set-text-input"
                />
              </div>
              <div>
                <TextInput
                  type="password"
                  required
                  autoComplete="new-password"
                  {...register("confirmPassword", {
                    required: t("set.required.confirmPassword"),
                  })}
                  label={t("set.labels.confirmPassword")}
                  error={errors.confirmPassword?.message as string}
                  data-testid="password-set-confirm-text-input"
                />
              </div>
            </>
          )}
        </div>

        {passwordComplexitySettings && !fieldsHidden && (
          <PasswordComplexity
            passwordComplexitySettings={passwordComplexitySettings}
            password={watchPassword}
            equals={!!watchPassword && watchPassword === watchConfirmPassword}
          />
        )}

        {linkFlow && linkTot && !resent && <Alert>{t("set.errors.linkUnusable")}</Alert>}

        {error && <Alert>{error}</Alert>}

        {linkFlow && resent && (
          <Alert type={AlertType.INFO}>
            <span ref={bestaetigungRef} tabIndex={-1} className="outline-none" data-testid="link-resent">
              {t("set.linkResent")}
            </span>
          </Alert>
        )}

        {/* Toter Link: ein Hauptknopf, der den neuen Link direkt an die Adresse des Kontos schickt (keine Adresse abtippen).
            Er bleibt stehen, während er schickt (gesperrt mit Spinner) und wenn das Schicken scheitert. */}
        {linkFlow && linkTot && !resent && (
          <div className="mt-4">
            <Button
              type="button"
              variant={ButtonVariants.Primary}
              disabled={loading}
              onClick={() => {
                resendCode();
              }}
              className="min-h-11"
              data-testid="new-link-button"
            >
              {loading && <Spinner className="mr-2 h-5 w-5" />} {t("set.newLink")}
            </Button>
          </div>
        )}

        {/* Bestätigung abgelaufen: ein Hauptknopf, der einen neuen Code an die Adresse des Kontos schickt und zur Code-Seite
            führt; er bleibt stehen, während er schickt, und wenn das Schicken scheitert. */}
        {verificationExpired && (
          <div className="mt-4">
            <Button
              ref={neuerCodeRef}
              type="button"
              variant={ButtonVariants.Primary}
              disabled={loading}
              onClick={() => {
                newCodeAfterExpiry();
              }}
              className="min-h-11"
              data-testid="new-code-after-expiry-button"
            >
              {loading && <Spinner className="mr-2 h-5 w-5" />} {t("set.newCode")}
            </Button>
          </div>
        )}

        {/* Falscher oder abgelaufener Code beim Abtippen: Weiter bleibt der Hauptknopf, der neue Code ist ein Nebenweg */}
        {codeProblem && !linkTot && (
          <div className="mt-2">
            <button
              type="button"
              disabled={loading}
              className="text-primary-light-500 hover:text-primary-light-400 dark:text-primary-dark-500 hover:dark:text-primary-dark-400 inline-flex min-h-11 cursor-pointer items-center text-sm underline underline-offset-4 disabled:cursor-default disabled:text-gray-400 dark:disabled:text-gray-700"
              onClick={() => {
                resendCode();
              }}
              data-testid="new-code-button"
            >
              {linkFlow ? t("set.newLink") : t("set.newCode")}
            </button>
          </div>
        )}

        <div className="mt-8 flex w-full flex-row items-center justify-between">
          <BackButton data-testid="back-button" />
          {!fieldsHidden && (
            <Button
              type="submit"
              variant={ButtonVariants.Primary}
              disabled={loading || !policyIsValid || !formState.isValid || watchPassword !== watchConfirmPassword}
              onClick={handleSubmit(submitPassword)}
              data-testid="submit-button"
            >
              {loading && <Spinner className="mr-2 h-5 w-5" />} <Translated i18nKey="set.submit" namespace="password" />
            </Button>
          )}
        </div>
      </form>
    </>
  );
}
