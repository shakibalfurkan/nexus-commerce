"use client";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { becomeSellerSchema, type BecomeSellerInput } from "@nexus/contracts";
import { Alert } from "@nexus/ui/components/alert";
import { Button } from "@nexus/ui/components/button";
import { becomeSellerAction } from "@/features/auth/actions";
import { isActionError, unwrapResult } from "@/lib/actionError";
import { AuthCheckboxField } from "@/features/auth/components/AuthField";
import { useState } from "react";

export function BecomeSellerForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<BecomeSellerInput>({
    resolver: zodResolver(becomeSellerSchema),
    defaultValues: { acceptSellerTerms: false },
  });

  const mutation = useMutation({
    mutationFn: async (values: BecomeSellerInput) =>
      unwrapResult(await becomeSellerAction(values)),
    onSuccess: (data) => {
      queryClient.clear();
      router.refresh();
      toast.success(
        "Seller access is ready. Sign in to your seller dashboard.",
      );
      window.location.assign(data.redirectTo);
    },
    onError: (error) => {
      if (!isActionError(error)) {
        const message = "Something went wrong. Please try again.";
        setServerError(message);
        toast.error(message);
        return;
      }
      if (error.fieldErrors.acceptSellerTerms) {
        setError("acceptSellerTerms", {
          type: "server",
          message: error.fieldErrors.acceptSellerTerms,
        });
      }
      if (error.status === 401) {
        router.replace("/login?next=/become-seller");
        return;
      }
      let message = error.message;
      if (error.status === 409 || error.fieldErrors.sellerRole) {
        message =
          error.fieldErrors.sellerRole ??
          "This account already has the seller role.";
      }
      setServerError(message);
      toast.error(message);
    },
  });

  return (
    <div className="space-y-4">
      {serverError ? <Alert variant="destructive">{serverError}</Alert> : null}
      <Alert variant="default">
        Once you become a seller you will be taken to the seller dashboard to
        sign in with your new seller access.
      </Alert>
      <form
        className="space-y-4"
        noValidate
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <AuthCheckboxField
          id="accept-seller-terms"
          label={
            <>
              I agree to the{" "}
              <span className="font-medium text-foreground">Seller Terms</span>{" "}
              and understand that my account will gain seller access.
            </>
          }
          error={errors.acceptSellerTerms?.message}
          registration={register("acceptSellerTerms")}
        />
        <Button
          type="submit"
          className="h-9 w-full"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? "Setting up seller access…" : "Become a seller"}
        </Button>
      </form>
    </div>
  );
}
