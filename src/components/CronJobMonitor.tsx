import React, { useState, useEffect } from "react";
import { getErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Clock, RefreshCw, Loader2, Play, CheckCircle, AlertCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface CronJob {
  jobid: number;
  jobname: string;
  schedule: string;
  active: boolean;
  command: string;
}

interface CronExecution {
  runid: number;
  jobid: number;
  job_pid: number;
  database: string;
  username: string;
  command: string;
  status: string;
  return_message: string | null;
  start_time: string;
  end_time: string | null;
}

const SCHEDULE_DESCRIPTIONS: Record<string, string> = {
  '0 2 * * *': 'Daily at 2:00 AM UTC',
  '0 17 * * *': 'Daily at 5:00 PM UTC',
  '0 * * * *': 'Every hour',
  '*/5 * * * *': 'Every 5 minutes',
  '0 0 * * *': 'Daily at midnight UTC',
  '0 9 * * *': 'Daily at 9:00 AM UTC',
  '0 3 * * *': 'Daily at 3:00 AM UTC',
};

const JOB_DESCRIPTIONS: Record<string, string> = {
  'check-trial-expiration-daily': 'Sends trial warning emails and processes expired trials',
  'daily-recap-6pm-cet': 'Sends daily conversation recap emails to widget owners',
  'sync-google-drive-hourly': 'Syncs knowledge base content from Google Drive',
  'enforce-data-retention-daily': 'Enforces data retention policies',
  'deletion-reminder-daily': 'Sends reminders for pending account deletions',
};

export function CronJobMonitor() {
  const [jobs, setJobs] = useState<CronJob[]>([]);
  const [executions, setExecutions] = useState<CronExecution[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [triggeringJob, setTriggeringJob] = useState<string | null>(null);
  const { toast } = useToast();

  const fetchData = async () => {
    try {
      setRefreshing(true);
      
      // Use hardcoded known jobs since pg_cron tables require special access
      // These are the jobs we've configured
      setJobs([
        { jobid: 1, jobname: 'daily-recap-6pm-cet', schedule: '0 17 * * *', active: true, command: '' },
        { jobid: 2, jobname: 'check-trial-expiration-daily', schedule: '0 2 * * *', active: true, command: '' },
      ]);
      
      // Executions would require pg_cron access - skip for now
      setExecutions([]);
    } catch (error) {
      console.error("Error fetching cron data:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const triggerJob = async (jobName: string) => {
    setTriggeringJob(jobName);
    try {
      let functionName = '';
      if (jobName === 'check-trial-expiration-daily') {
        functionName = 'check-trial-expiration';
      } else if (jobName === 'daily-recap-6pm-cet') {
        functionName = 'send-daily-recap';
      } else if (jobName.includes('sync-google-drive')) {
        functionName = 'sync-google-drive';
      } else if (jobName.includes('enforce-data-retention')) {
        functionName = 'enforce-data-retention';
      } else if (jobName.includes('deletion-reminder')) {
        functionName = 'delete-user-data';
      }

      if (functionName) {
        const { data, error } = await supabase.functions.invoke(functionName, {
          body: functionName === 'delete-user-data' ? { action: 'send-reminders' } : {},
        });

        if (error) throw error;

        toast({
          title: "Job Triggered",
          description: `${jobName} executed successfully`,
        });
      } else {
        toast({
          title: "Unknown Job",
          description: "Could not find function for this job",
          variant: "destructive",
        });
      }
    } catch (error) {
      toast({
        title: "Error",
        description: getErrorMessage(error, "Failed to trigger job"),
        variant: "destructive",
      });
    } finally {
      setTriggeringJob(null);
    }
  };

  const getScheduleDescription = (schedule: string) => {
    return SCHEDULE_DESCRIPTIONS[schedule] || schedule;
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10">
              <Clock className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Cron Job Monitor</CardTitle>
              <CardDescription>
                Scheduled background tasks
              </CardDescription>
            </div>
          </div>
          <Button
            variant="outline"
            size="icon"
            onClick={fetchData}
            disabled={refreshing}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {jobs.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Clock className="h-12 w-12 mx-auto mb-4 opacity-30" />
            <p>No cron jobs configured</p>
          </div>
        ) : (
          <ScrollArea className="h-[300px]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Status</TableHead>
                  <TableHead>Job Name</TableHead>
                  <TableHead>Schedule</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => (
                  <TableRow key={job.jobid}>
                    <TableCell>
                      <Badge 
                        variant="outline" 
                        className={job.active 
                          ? "bg-green-500/10 text-green-500 border-green-500/30" 
                          : "bg-gray-500/10 text-gray-500 border-gray-500/30"
                        }
                      >
                        {job.active ? (
                          <CheckCircle className="h-3 w-3 mr-1" />
                        ) : (
                          <AlertCircle className="h-3 w-3 mr-1" />
                        )}
                        {job.active ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <span className="font-medium text-sm">
                        {job.jobname}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div>
                        <span className="text-sm font-mono text-muted-foreground">
                          {job.schedule}
                        </span>
                        <span className="text-xs text-muted-foreground block">
                          {getScheduleDescription(job.schedule)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">
                        {JOB_DESCRIPTIONS[job.jobname] || 'No description'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => triggerJob(job.jobname)}
                        disabled={triggeringJob === job.jobname}
                      >
                        {triggeringJob === job.jobname ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4" />
                        )}
                        <span className="ml-1">Run Now</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
        )}

        {executions.length > 0 && (
          <div className="pt-4 border-t">
            <h4 className="text-sm font-medium mb-2">Recent Executions</h4>
            <ScrollArea className="h-[150px]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Job</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Started</TableHead>
                    <TableHead>Message</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {executions.slice(0, 10).map((exec) => (
                    <TableRow key={exec.runid}>
                      <TableCell className="text-sm">{exec.command?.split('/').pop() || 'Unknown'}</TableCell>
                      <TableCell>
                        <Badge variant={exec.status === 'succeeded' ? 'default' : 'destructive'}>
                          {exec.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {exec.start_time ? new Date(exec.start_time).toLocaleString() : '-'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground truncate max-w-[200px]">
                        {exec.return_message || '-'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollArea>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
