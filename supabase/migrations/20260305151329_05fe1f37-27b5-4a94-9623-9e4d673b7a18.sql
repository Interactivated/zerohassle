
-- DELETE policy for knowledge_documents: widget owners + admins
CREATE POLICY "Widget owners and admins can delete knowledge documents"
ON public.knowledge_documents
FOR DELETE
TO authenticated
USING (
  public.is_widget_owner(auth.uid(), widget_id)
  OR public.has_role(auth.uid(), 'admin'::app_role)
);

-- DELETE policy for document_chunks: widget owners + admins
CREATE POLICY "Widget owners and admins can delete document chunks"
ON public.document_chunks
FOR DELETE
TO authenticated
USING (
  public.is_widget_owner(auth.uid(), widget_id)
  OR public.has_role(auth.uid(), 'admin'::app_role)
);
