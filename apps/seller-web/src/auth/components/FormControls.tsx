import type { ReactNode } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";
import { Button } from "@nexus/ui/components/button";
import { Checkbox } from "@nexus/ui/components/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@nexus/ui/components/field";
import { Input } from "@nexus/ui/components/input";
import { Alert } from "@nexus/ui/components/alert";

export function AppTextField({
  id,
  label,
  type = "text",
  autoComplete,
  placeholder,
  inputMode,
  maxLength,
  autoFocus,
  description,
  error,
  registration,
}: {
  id: string;
  label: string;
  type?: string;
  autoComplete?: string;
  placeholder?: string;
  inputMode?: "text" | "email" | "numeric" | "tel" | "url";
  maxLength?: number;
  autoFocus?: boolean;
  description?: string;
  error?: string | undefined;
  registration: UseFormRegisterReturn;
}) {
  const descriptionId = description ? `${id}-description` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(" ");

  return (
    <Field data-invalid={error ? "true" : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type={type}
        autoComplete={autoComplete}
        placeholder={placeholder}
        inputMode={inputMode}
        maxLength={maxLength}
        autoFocus={autoFocus}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...registration}
      />
      {description ? (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      ) : null}
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </Field>
  );
}

export function AppCheckboxField({
  id,
  label,
  error,
  registration,
}: {
  id: string;
  label: ReactNode;
  error?: string | undefined;
  registration: UseFormRegisterReturn;
}) {
  const errorId = error ? `${id}-error` : undefined;

  return (
    <Field data-invalid={error ? "true" : undefined}>
      <div className="flex items-start gap-2.5">
        <Checkbox
          id={id}
          className="mt-0.5"
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
          {...registration}
        />
        <FieldLabel
          htmlFor={id}
          className="text-sm leading-5 font-normal text-foreground"
        >
          {label}
        </FieldLabel>
      </div>
      {error ? <FieldError id={errorId}>{error}</FieldError> : null}
    </Field>
  );
}

export function SubmitButton({
  pending,
  label,
  pendingLabel,
}: {
  pending: boolean;
  label: string;
  pendingLabel: string;
}) {
  return (
    <Button type="submit" className="h-9 w-full" disabled={pending}>
      {pending ? pendingLabel : label}
    </Button>
  );
}

export function FormErrorAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return <Alert variant="destructive">{message}</Alert>;
}
